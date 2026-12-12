import { Plan } from "@ev3d/plan-core";
import { z } from "zod";

/** Minimal async key-value store (idb-keyval in the app, a Map in tests). */
export interface Kv {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Camera and lighting the project was last viewed with, restored on reopen. */
export const ViewState = z.object({
  mode: z.enum(["orbit", "top"]),
  position: z.tuple([z.number(), z.number(), z.number()]),
  target: z.tuple([z.number(), z.number(), z.number()]),
  timeOfDay: z.number().min(0).max(24).nullable(),
});
export type ViewState = z.infer<typeof ViewState>;

export interface ProjectStats {
  walls: number;
  rooms: number;
  furniture: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Small image for the "Projelerim" list (data URL). */
  thumbnail?: string;
  stats: ProjectStats;
  /** Model plans (GLB/IFC) store the model under this key in the model store. */
  modelKey?: string;
}

export interface Project {
  meta: ProjectMeta;
  plan: Plan;
  view: ViewState | null;
}

const META = "meta:";
const PLAN = "plan:";
const VIEW = "view:";

export function planStats(plan: Plan): ProjectStats {
  let walls = 0;
  let rooms = 0;
  let furniture = 0;
  for (const f of plan.floors) {
    walls += f.walls.length;
    rooms += f.rooms.length;
    furniture += f.furniture.length;
  }
  return { walls, rooms, furniture };
}

export function newProjectId(now = Date.now(), rand = Math.random): string {
  return `p${now.toString(36)}${Math.floor(rand() * 36 ** 4)
    .toString(36)
    .padStart(4, "0")}`;
}

/**
 * Projects in a key-value store: `meta:<id>` (listing, small), `plan:<id>` (the PlanJSON) and
 * `view:<id>` (camera), so the "Projelerim" list never loads whole plans.
 */
export function createProjectRepo(kv: Kv, now: () => number = Date.now) {
  const readMeta = async (id: string) => (await kv.get(META + id)) as ProjectMeta | undefined;

  return {
    async list(): Promise<ProjectMeta[]> {
      const keys = (await kv.keys()).filter((k) => k.startsWith(META));
      const metas = await Promise.all(keys.map((k) => kv.get(k) as Promise<ProjectMeta>));
      return metas.filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
    },

    getMeta: readMeta,

    /** The project, or null when it does not exist or its plan no longer parses. */
    async get(id: string): Promise<Project | null> {
      const meta = await readMeta(id);
      if (!meta) return null;
      const parsed = Plan.safeParse(await kv.get(PLAN + id));
      if (!parsed.success) return null;
      const view = ViewState.safeParse(await kv.get(VIEW + id));
      return { meta, plan: parsed.data, view: view.success ? view.data : null };
    },

    async create(plan: Plan, opts: { view?: ViewState | null; id?: string } = {}) {
      const id = opts.id ?? newProjectId(now());
      const t = now();
      const meta: ProjectMeta = {
        id,
        name: plan.name,
        createdAt: t,
        updatedAt: t,
        stats: planStats(plan),
        ...(plan.source.model ? { modelKey: plan.source.model.key } : {}),
      };
      await kv.set(PLAN + id, plan);
      if (opts.view) await kv.set(VIEW + id, opts.view);
      await kv.set(META + id, meta);
      return meta;
    },

    /** Saves the plan and/or view; the name follows the plan's name. */
    async save(
      id: string,
      data: { plan?: Plan; view?: ViewState | null; thumbnail?: string },
    ): Promise<ProjectMeta | null> {
      const meta = await readMeta(id);
      if (!meta) return null;
      const next: ProjectMeta = { ...meta, updatedAt: now() };
      if (data.plan) {
        await kv.set(PLAN + id, data.plan);
        next.name = data.plan.name;
        next.stats = planStats(data.plan);
        if (data.plan.source.model) next.modelKey = data.plan.source.model.key;
        else delete next.modelKey;
      }
      if (data.view) await kv.set(VIEW + id, data.view);
      if (data.thumbnail) next.thumbnail = data.thumbnail;
      await kv.set(META + id, next);
      return next;
    },

    async rename(id: string, name: string) {
      const project = await this.get(id);
      const trimmed = name.trim();
      if (!project || !trimmed) return null;
      return this.save(id, { plan: { ...project.plan, name: trimmed } });
    },

    async duplicate(id: string, name: string) {
      const project = await this.get(id);
      if (!project) return null;
      const meta = await this.create({ ...project.plan, name }, { view: project.view });
      if (project.meta.thumbnail) await this.save(meta.id, { thumbnail: project.meta.thumbnail });
      return (await readMeta(meta.id)) ?? meta;
    },

    async remove(id: string) {
      await kv.del(META + id);
      await kv.del(PLAN + id);
      await kv.del(VIEW + id);
    },

    /** Model keys still used by some project (the rest can be pruned). */
    async modelKeys(): Promise<string[]> {
      return (await this.list()).flatMap((m) => (m.modelKey ? [m.modelKey] : []));
    },
  };
}

export type ProjectRepo = ReturnType<typeof createProjectRepo>;

/** A Map-backed store, for tests and as a fallback when IndexedDB is unavailable. */
export function memoryKv(): Kv & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => structuredClone(data.get(k)),
    set: async (k, v) => {
      data.set(k, structuredClone(v));
    },
    del: async (k) => {
      data.delete(k);
    },
    keys: async () => [...data.keys()],
  };
}
