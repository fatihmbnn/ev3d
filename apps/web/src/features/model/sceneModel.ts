import type { PlanSource } from "@ev3d/plan-core";
import {
  Box3,
  Group,
  Matrix4,
  Vector3,
  type BufferGeometry,
  type Mesh,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ktx2LoaderReady } from "../viewer/house/textureLibrary";
import { getModel } from "./modelStore";

export type ModelInfo = NonNullable<PlanSource["model"]>;

export interface LoadedModel {
  /** The model, scaled and moved into plan space (metres, floor at y = 0). */
  object: Object3D;
  /** World-space triangles for the walk-mode collider. */
  collider: { vertices: Float32Array; indices: Uint32Array };
}

let loader: Promise<GLTFLoader> | null = null;
export function gltfLoader(): Promise<GLTFLoader> {
  loader ??= ktx2LoaderReady().then((ktx2) =>
    new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder),
  );
  return loader;
}

/**
 * Loader for the import screen: no KTX2, because the transcoder needs a renderer, which the
 * import screen does not have. Models with KTX2 textures fail here with a clear message.
 */
export const importLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** World-space positions/indices of every mesh under `root` (matrixWorld must be current). */
export function worldTriangles(root: Object3D) {
  const verts: number[] = [];
  const idx: number[] = [];
  const v = new Vector3();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry as BufferGeometry;
    const pos = g.getAttribute("position");
    if (!pos) return;
    const base = verts.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      verts.push(v.x, v.y, v.z);
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < pos.count; i++) idx.push(base + i);
  });
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}

/** Wraps a loaded scene so `unitScale` and `offset` put it into plan space. */
export function placeModel(scene: Object3D, info: Pick<ModelInfo, "unitScale" | "offset">): Group {
  const g = new Group();
  g.name = "model";
  g.add(scene);
  g.matrixAutoUpdate = false;
  g.matrix.copy(
    new Matrix4()
      .makeTranslation(info.offset.x, info.offset.y, info.offset.z)
      .multiply(new Matrix4().makeScale(info.unitScale, info.unitScale, info.unitScale)),
  );
  g.updateMatrixWorld(true);
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  return g;
}

const cache = new Map<string, Promise<LoadedModel>>();

/** Loads (once) the model of a plan from IndexedDB. */
export function loadPlanModel(info: ModelInfo): Promise<LoadedModel> {
  let p = cache.get(info.key);
  if (!p) {
    p = (async () => {
      const blob = await getModel(info.key);
      if (!blob) throw new Error("Model dosyası bu tarayıcıda bulunamadı; dosyayı yeniden yükle.");
      const gltf = await (await gltfLoader()).parseAsync(await blob.arrayBuffer(), "");
      const object = placeModel(gltf.scene, info);
      return { object, collider: worldTriangles(object) };
    })();
    p.catch(() => cache.delete(info.key));
    cache.set(info.key, p);
  }
  return p;
}

/** Bounds of an object in its own world space. */
export const boundsOf = (o: Object3D) => new Box3().setFromObject(o);
