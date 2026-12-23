import {
  Color,
  Matrix4,
  type BufferGeometry,
  type Material,
  type Mesh,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ktx2LoaderReady } from "../viewer/house/textureLibrary";
import type { CatalogMaterial } from "./catalog";
import { shadowCasters } from "./shadowCasters";

/** One draw of a model: geometry + material, with its transform inside the model. */
export interface ModelPart {
  geometry: BufferGeometry;
  material: Material;
  /** GLB material name (= catalog material slot). */
  slot: string;
  matrix: Matrix4;
  castShadow: boolean;
}

export interface Model {
  parts: ModelPart[];
}

let loader: Promise<GLTFLoader> | null = null;
const models = new Map<string, Promise<Model>>();

function getLoader(): Promise<GLTFLoader> {
  loader ??= ktx2LoaderReady().then((ktx2) =>
    new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder),
  );
  return loader;
}

/** Loads (once) a furniture GLB and flattens it into parts. */
export function loadModel(url: string, noShadow = false): Promise<Model> {
  let p = models.get(url);
  if (!p) {
    p = getLoader().then(async (l) => {
      const gltf = await l.loadAsync(url);
      const root: Object3D = gltf.scene;
      root.updateMatrixWorld(true);
      const parts: ModelPart[] = [];
      root.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        const material = cheapGlass(mesh.material as Material);
        parts.push({
          geometry: mesh.geometry,
          material,
          slot: material.name,
          matrix: mesh.matrixWorld.clone(),
          castShadow: !noShadow,
        });
      });
      if (!noShadow) shadowCasters(parts).forEach((on, i) => (parts[i]!.castShadow = on));
      return { parts };
    });
    p.catch(() => models.delete(url));
    models.set(url, p);
  }
  return p;
}

/**
 * Transmission (KHR_materials_transmission) makes three.js render the whole opaque scene again
 * into a transmission target every frame. Furniture glass does not need refraction: plain
 * alpha blending looks the same at room scale and keeps the draw call budget.
 */
function cheapGlass(material: Material): Material {
  const m = material as MeshPhysicalMaterial;
  if (!m.isMeshPhysicalMaterial || !(m.transmission > 0)) return material;
  m.opacity = Math.min(m.opacity, 0.25 + 0.75 * (1 - m.transmission));
  m.transmission = 0;
  m.transparent = true;
  m.depthWrite = false;
  m.needsUpdate = true;
  return m;
}

const variants = new Map<string, Material>();

/** Material for a slot with an optional catalog override (cached per base material + id). */
export function variantMaterial(base: Material, id: string | undefined, def?: CatalogMaterial) {
  if (!id || !def) return base;
  const key = `${base.uuid}:${id}`;
  let m = variants.get(key);
  if (!m) {
    const std = (base as MeshStandardMaterial).clone();
    std.color = new Color(def.color);
    if (!def.tint) std.map = null;
    if (def.roughness !== undefined) {
      std.roughness = def.roughness;
      std.roughnessMap = null;
    }
    if (def.metalness !== undefined) {
      std.metalness = def.metalness;
      std.metalnessMap = null;
    }
    std.name = base.name;
    m = std;
    variants.set(key, m);
  }
  return m;
}

const warnings = new Map<string, Material>();

/** Red-tinted copy for colliding previews. */
export function collidingMaterial(base: Material): Material {
  let m = warnings.get(base.uuid);
  if (!m) {
    const std = (base as MeshStandardMaterial).clone();
    std.emissive = new Color("#ff2020");
    std.emissiveIntensity = 0.6;
    m = std;
    warnings.set(base.uuid, m);
  }
  return m;
}
