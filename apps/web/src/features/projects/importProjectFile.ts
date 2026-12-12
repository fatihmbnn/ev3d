import { loadCatalog } from "@/features/furniture/catalog";
import { base64ToBlob } from "@/features/export/download";
import { putModel } from "@/features/model/modelStore";
import { parseProjectFile, PROJECT_FILE_EXT } from "./fileFormat";
import { startProject } from "./store";

export const isProjectFile = (file: File) => file.name.toLowerCase().endsWith(PROJECT_FILE_EXT);

/**
 * Opens a `.ev3d.json` as a new project (the file's plan keeps its own id; the project gets a
 * new one, so the same file can be opened twice). Returns the project id and notes for the user.
 */
export async function importProjectFile(file: File): Promise<{ id: string; notes: string[] }> {
  const ids = await loadCatalog()
    .then((c) => new Set(c.items.map((i) => i.id)))
    .catch(() => undefined);
  const parsed = parseProjectFile(await file.text(), ids);
  if (!parsed.ok) throw new Error(parsed.error);
  const { plan, view, model } = parsed.file;
  if (model) await putModel(model.key, base64ToBlob(model.base64, "model/gltf-binary"));
  const id = await startProject(plan, view ?? null);
  const notes = parsed.missing.length
    ? [
        `Katalogda olmayan ${parsed.missing.length} eşya görünmeyecek: ${parsed.missing.join(", ")}.`,
      ]
    : [];
  return { id, notes };
}
