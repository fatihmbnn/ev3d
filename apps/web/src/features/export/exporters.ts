import type { Plan } from "@ev3d/plan-core";
import type { Object3D } from "three";
import { loadCatalog } from "@/features/furniture/catalog";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { getModel } from "@/features/model/modelStore";
import { toProjectFile, type ProjectFile } from "@/features/projects/fileFormat";
import type { ViewState } from "@/features/projects/repo";
import { useViewerStore } from "@/store/viewerStore";
import { blobToBase64 } from "./download";
import { buildExportScene } from "./exportScene";

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** `.ev3d.json` of a plan, with its catalog references and, for model plans, the model. */
export async function projectFileBlob(plan: Plan, view: ViewState | null): Promise<Blob> {
  const catalog = await loadCatalog()
    .then((c) =>
      c.items.map((i) => ({ id: i.id, name: i.name, license: i.license, source: i.source })),
    )
    .catch(() => []);
  let model: ProjectFile["model"];
  const info = plan.source.model;
  if (info) {
    const blob = await getModel(info.key);
    if (!blob) throw new Error("3D model bu tarayıcıda bulunamadı; proje modelsiz kaydedilemez.");
    model = { key: info.key, base64: await blobToBase64(blob) };
  }
  const file = toProjectFile(plan, { view, catalog, model });
  return new Blob([JSON.stringify(file)], { type: "application/json" });
}

/**
 * GLB of the house and its furniture as shown (doc §10, GLTFExporter). KTX2 textures are
 * decompressed to PNG by three's texture utils; textures above 2048 px are scaled down.
 */
export async function exportGlb(): Promise<Blob> {
  const rig = useViewerStore.getState().rig;
  if (!rig) throw new Error("3D sahne hazır değil.");
  // Selection outlines and handles are not part of the house.
  useFurnitureStore.getState().select(null);
  // The file gets whole walls, whatever the maket shows.
  useViewerStore.setState({ exporting: true });
  try {
    rig.three().invalidate();
    await nextFrame();
    await nextFrame();
    return await writeGlb(rig.three().scene);
  } finally {
    useViewerStore.setState({ exporting: false });
    rig.three().invalidate();
  }
}

async function writeGlb(scene: Object3D): Promise<Blob> {
  const source = scene.getObjectByName("ev3d-export");
  if (!source) throw new Error("Dışa aktarılacak ev bulunamadı.");
  const [{ GLTFExporter }, textureUtils] = await Promise.all([
    import("three/examples/jsm/exporters/GLTFExporter.js"),
    import("three/examples/jsm/utils/WebGLTextureUtils.js"),
  ]);
  const exporter = new GLTFExporter();
  exporter.setTextureUtils(textureUtils);
  const root = buildExportScene(source);
  const glb = await exporter.parseAsync(root, { binary: true, maxTextureSize: 2048 });
  return new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" });
}
