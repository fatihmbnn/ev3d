import { analyzeModel } from "@ev3d/importers";
import type { Plan, PlanSource } from "@ev3d/plan-core";
import type { Object3D } from "three";
import { putModel, pruneModels } from "./modelStore";
import { importLoader, worldTriangles } from "./sceneModel";

export interface ModelImport {
  plan: Plan;
  warnings: string[];
  report: {
    unit: string;
    size: { x: number; y: number; z: number };
    triangles: number;
    floorY: number;
  };
}

/** Scene → binary glTF (used for OBJ files and IFC geometry so every model is stored alike). */
export async function sceneToGlb(scene: Object3D): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const out = await new GLTFExporter().parseAsync(scene, { binary: true });
  return new Blob([out as ArrayBuffer], { type: "model/gltf-binary" });
}

/**
 * A loaded scene in file units → model plan (doc §4.7): units from the height, floor from the
 * largest horizontal surface, footprint as one room so furniture and walking have a floor.
 */
export async function modelPlan(
  scene: Object3D,
  glb: Blob,
  fileName: string,
  format: PlanSource["format"],
): Promise<ModelImport> {
  scene.updateMatrixWorld(true);
  const tri = worldTriangles(scene);
  const a = analyzeModel([{ positions: tri.vertices, indices: tri.indices }]);
  const s = a.unitScale;
  const key = `model_${Date.now().toString(36)}`;
  await putModel(key, glb);
  // Models of saved projects stay; leftovers of abandoned imports go.
  const { projects } = await import("@/features/projects/store");
  await pruneModels([key, ...(await projects.modelKeys())]);
  const size = { x: a.size.x, y: (a.max.y - a.floorY) * s, z: a.size.z };
  const warnings: string[] = [];
  if (a.unitLabel !== "m")
    warnings.push(`Model ${a.unitLabel} biriminde görünüyor; metreye çevrildi (×${s}).`);
  if (Math.abs(a.floorY - a.min.y) * s > 0.05)
    warnings.push(`Zemin ${((a.floorY - a.min.y) * s).toFixed(2)} m yükseklikte bulundu.`);
  const height = Math.min(Math.max(size.y, 2.2), 3);
  const plan: Plan = {
    version: 1,
    id: `import_${Date.now().toString(36)}`,
    name: fileName.replace(/\.[^.]+$/, ""),
    source: {
      format,
      fileName,
      model: {
        key,
        fileName,
        unitScale: s,
        offset: { x: -a.min.x * s, y: -a.floorY * s, z: -a.min.z * s },
        size,
      },
    },
    floors: [
      {
        id: "f0",
        name: "Zemin kat",
        elevation: 0,
        walls: [],
        openings: [],
        rooms: [
          {
            id: "model_area",
            name: "Model",
            type: "living",
            polygon: [
              { x: 0, y: 0 },
              { x: size.x, y: 0 },
              { x: size.x, y: size.z },
              { x: 0, y: size.z },
            ],
            floorMaterial: "parquet_oak",
            wallMaterial: "paint_white",
          },
        ],
        furniture: [],
      },
    ],
    settings: { defaultWallHeight: height, northAngle: 0, timeOfDay: 14 },
  };
  return {
    plan,
    warnings,
    report: { unit: a.unitLabel, size, triangles: a.triangles, floorY: a.floorY * s },
  };
}

/** GLB, self-contained glTF or OBJ file → model plan. */
export async function importModelFile(file: File): Promise<ModelImport> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".obj")) {
    const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
    const scene = new OBJLoader().parse(await file.text());
    return modelPlan(scene, await sceneToGlb(scene), file.name, "glb");
  }
  const data = await file.arrayBuffer();
  let gltf;
  try {
    gltf = await importLoader().parseAsync(data, "");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      name.endsWith(".gltf")
        ? `glTF okunamadı (${msg}). Harici dosyalara bağlı .gltf yerine tek dosya .glb yükle.`
        : `Model okunamadı: ${msg}`,
      { cause: e },
    );
  }
  const blob = name.endsWith(".glb") ? file : await sceneToGlb(gltf.scene);
  return modelPlan(gltf.scene, blob, file.name, "glb");
}
