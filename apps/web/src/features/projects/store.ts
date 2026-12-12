import { Plan } from "@ev3d/plan-core";
import { createStore, del, get, keys, set } from "idb-keyval";
import { create } from "zustand";
import { createProjectRepo, memoryKv, type Kv, type ViewState } from "./repo";

/**
 * Projects live in IndexedDB (doc §10, idb-keyval). The current project's id is the only thing
 * in localStorage: it tells "Son projeye devam et" and `?view=draft` which project to open.
 */
function idbKv(): Kv {
  if (typeof indexedDB === "undefined") return memoryKv();
  const store = createStore("ev3d-projects", "kv");
  return {
    get: (k) => get(k, store),
    set: (k, v) => set(k, v, store),
    del: (k) => del(k, store),
    keys: async () => (await keys(store)).map(String),
  };
}

export const projects = createProjectRepo(idbKv());

const CURRENT_KEY = "ev3d.currentProject";
/** The single-draft key of Faz 4–7, moved into a project on first start. */
const LEGACY_DRAFT_KEY = "ev3d.draft.v1";

export function currentProjectId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

export function setCurrentProject(id: string | null) {
  try {
    if (id) localStorage.setItem(CURRENT_KEY, id);
    else localStorage.removeItem(CURRENT_KEY);
  } catch {
    // Storage disabled: the URL still carries the project id.
  }
}

let migration: Promise<void> | null = null;

/** Moves the old localStorage draft into a project once. */
export function migrateLegacyDraft(): Promise<void> {
  migration ??= (async () => {
    let raw: string | null;
    try {
      raw = localStorage.getItem(LEGACY_DRAFT_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const parsed = Plan.safeParse(JSON.parse(raw));
      if (parsed.success) {
        const meta = await projects.create(parsed.data);
        if (!currentProjectId()) setCurrentProject(meta.id);
      }
    } catch {
      // An unreadable draft is dropped.
    }
    localStorage.removeItem(LEGACY_DRAFT_KEY);
  })();
  return migration;
}

/** Creates a project for a plan and makes it the current one. */
export async function startProject(plan: Plan, view?: ViewState | null): Promise<string> {
  await migrateLegacyDraft();
  const meta = await projects.create(plan, { view });
  setCurrentProject(meta.id);
  return meta.id;
}

/** The project to open: the given id, else the current one. */
export async function openProject(id?: string | null) {
  await migrateLegacyDraft();
  const target = id ?? currentProjectId();
  if (!target) return null;
  const project = await projects.get(target);
  if (project) setCurrentProject(project.meta.id);
  return project;
}

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

/** Save status shown in the top bar ("Kaydedildi"). */
export const useSaveStatus = create<{ state: SaveState; savedAt: number | null }>(() => ({
  state: "idle",
  savedAt: null,
}));

export const AUTOSAVE_DELAY_MS = 2000;

interface Pending {
  plan?: Plan;
  view?: ViewState | null;
  /** Called at write time for a fresh thumbnail (3D view), when the plan or view changed. */
  thumbnail?: () => Promise<string | null>;
}

/**
 * Debounced writer for one project (doc §10: 2 s). Changes merge until the timer fires;
 * `flush` writes at once (leaving a screen, Kaydet, closing the tab).
 */
export function createAutosaver(id: string, delay = AUTOSAVE_DELAY_MS) {
  let pending: Pending | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const write = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const job = pending;
    pending = null;
    if (!job) return writing;
    useSaveStatus.setState({ state: "saving" });
    // The plan and view are written first: a closing tab must not wait for the image.
    writing = writing
      .then(() => projects.save(id, { plan: job.plan, view: job.view }))
      .then(
        (meta) => useSaveStatus.setState({ state: meta ? "saved" : "error", savedAt: Date.now() }),
        () => useSaveStatus.setState({ state: "error" }),
      )
      .then(async () => {
        const thumbnail = await job.thumbnail?.().catch(() => null);
        if (thumbnail) await projects.save(id, { thumbnail }).catch(() => null);
      });
    return writing;
  };

  const onHide = () => {
    if (document.visibilityState === "hidden") void write();
  };
  const onPageHide = () => void write();
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener("visibilitychange", onHide);

  return {
    id,
    schedule(change: Pending) {
      pending = { ...pending, ...change };
      useSaveStatus.setState({ state: "pending" });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void write(), delay);
    },
    flush: write,
    /** Writes what is pending and stops listening. */
    dispose() {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onHide);
      return write();
    },
  };
}

export type Autosaver = ReturnType<typeof createAutosaver>;
