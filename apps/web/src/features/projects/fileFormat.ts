import { Plan, type FurnitureInstance } from "@ev3d/plan-core";
import { z } from "zod";
import { ViewState } from "./repo";

/** Catalog entry used by the project, so a file opened elsewhere can say what is missing. */
export const CatalogRef = z.object({
  id: z.string(),
  name: z.string(),
  license: z.string().optional(),
  source: z.string().optional(),
});
export type CatalogRef = z.infer<typeof CatalogRef>;

/** `.ev3d.json` (doc §10): the plan, the catalog items it uses and, for model plans, the model. */
export const ProjectFile = z.object({
  format: z.literal("ev3d"),
  version: z.literal(1),
  savedAt: z.string(),
  plan: Plan,
  view: ViewState.nullable().optional(),
  catalog: z.array(CatalogRef),
  /** GLB of a model plan (base64), keyed like `plan.source.model.key`. */
  model: z.object({ key: z.string(), base64: z.string() }).optional(),
});
export type ProjectFile = z.infer<typeof ProjectFile>;

export const PROJECT_FILE_EXT = ".ev3d.json";

export function usedCatalogIds(plan: Plan): string[] {
  const ids = new Set<string>();
  for (const f of plan.floors)
    for (const i of f.furniture as FurnitureInstance[]) ids.add(i.catalogId);
  return [...ids].sort();
}

export function toProjectFile(
  plan: Plan,
  opts: {
    view?: ViewState | null;
    catalog: readonly CatalogRef[];
    model?: { key: string; base64: string };
    now?: Date;
  },
): ProjectFile {
  const used = new Set(usedCatalogIds(plan));
  const known = new Map(opts.catalog.map((c) => [c.id, c]));
  return {
    format: "ev3d",
    version: 1,
    savedAt: (opts.now ?? new Date()).toISOString(),
    plan,
    view: opts.view ?? null,
    catalog: [...used].map((id) => known.get(id) ?? { id, name: id }),
    ...(opts.model ? { model: opts.model } : {}),
  };
}

export type ParsedProjectFile =
  { ok: true; file: ProjectFile; missing: string[] } | { ok: false; error: string };

/**
 * Reads a `.ev3d.json` file. `catalogIds` are the items this app has: furniture of missing items
 * is kept in the plan (it shows nothing) and listed in `missing`.
 */
export function parseProjectFile(
  text: string,
  catalogIds?: ReadonlySet<string>,
): ParsedProjectFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "Dosya okunamadı: geçerli bir JSON değil." };
  }
  const head = json as { format?: unknown; version?: unknown } | null;
  if (!head || typeof head !== "object" || head.format !== "ev3d") {
    return { ok: false, error: "Bu bir EV3D proje dosyası (.ev3d.json) değil." };
  }
  if (head.version !== 1) {
    return {
      ok: false,
      error: `Bu dosya daha yeni bir EV3D sürümüyle kaydedilmiş (sürüm ${String(head.version)}).`,
    };
  }
  const parsed = ProjectFile.safeParse(json);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(".") || "dosya";
    return { ok: false, error: `Proje dosyası bozuk (${where}).` };
  }
  const file = parsed.data;
  if (file.plan.source.model && file.model?.key !== file.plan.source.model.key) {
    return { ok: false, error: "Proje dosyasında 3D model eksik." };
  }
  const missing = catalogIds ? usedCatalogIds(file.plan).filter((id) => !catalogIds.has(id)) : [];
  return { ok: true, file, missing };
}

/** File name for a plan name: Turkish letters folded, unsafe characters dropped. */
export function projectFileName(name: string, ext = PROJECT_FILE_EXT): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", İ: "i" };
  const base = name
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüİ]/g, (c) => map[c] ?? c)
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
  return (base || "ev") + ext;
}
