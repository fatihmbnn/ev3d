import { DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, Vector2 } from "three";
import { WALL_PAINTS } from "./finishes";
import { loadTextureSet } from "./textureLibrary";

/**
 * PBR material library. Materials are created synchronously with a matching base colour and
 * upgraded in place once their KTX2 textures arrive; `onTexturesLoaded` lets the canvas re-render.
 */
interface FloorSpec {
  /** Texture set id in materials.json; undefined = untextured. */
  textures?: string;
  /** Fallback colour until textures load, and multiplier afterwards (white = texture as-is). */
  color: string;
  roughness: number;
  clearcoat: number;
  normalScale: number;
  /** Colour multiplied over the texture once loaded (default white). */
  tint?: string;
}

const FLOORS: Record<string, FloorSpec> = {
  parquet_oak: {
    textures: "parquet_oak",
    color: "#b88a5b",
    roughness: 1,
    clearcoat: 0.1,
    normalScale: 0.6,
  },
  parquet_walnut: {
    textures: "parquet_walnut",
    color: "#7a5236",
    roughness: 1,
    clearcoat: 0.1,
    normalScale: 0.6,
    // The source planks are a weathered grey-brown; warm them towards walnut.
    tint: "#e8b98e",
  },
  tile_white: {
    textures: "tile_white",
    color: "#e4e2dc",
    roughness: 1,
    clearcoat: 0.2,
    normalScale: 0.8,
  },
  /** The white tiles in charcoal; the stone of tile_grey is too rustic for a bathroom. */
  tile_dark: {
    textures: "tile_white",
    color: "#5d6064",
    roughness: 1,
    clearcoat: 0.2,
    normalScale: 0.8,
    tint: "#6c7075",
  },
  tile_grey: {
    textures: "tile_grey",
    color: "#a9a8a4",
    roughness: 1,
    clearcoat: 0.1,
    normalScale: 0.8,
  },
  marble: { textures: "marble", color: "#e8e6e1", roughness: 1, clearcoat: 0.3, normalScale: 0.5 },
  parquet_herringbone: {
    textures: "parquet_herringbone",
    color: "#b98d60",
    roughness: 1,
    clearcoat: 0.12,
    normalScale: 0.5,
  },
  /** Outdoor boards of a balcony: the weathered planks as they are. */
  deck: {
    textures: "parquet_walnut",
    color: "#8a6f57",
    roughness: 1,
    clearcoat: 0,
    normalScale: 1,
  },
  carpet: { color: "#8c8f94", roughness: 0.95, clearcoat: 0, normalScale: 1 },
};

type Listener = () => void;
const listeners = new Set<Listener>();
/** Subscribe to texture upgrades (returns an unsubscribe function). */
export function onTexturesLoaded(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const notify = () => listeners.forEach((fn) => fn());

const cache = new Map<string, MeshStandardMaterial>();
function cached<T extends MeshStandardMaterial>(key: string, make: () => T): T {
  let m = cache.get(key);
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m as T;
}

export function floorMaterial(id: string): MeshPhysicalMaterial {
  return cached(`floor:${id}`, () => {
    const spec = FLOORS[id] ?? FLOORS.parquet_oak!;
    const m = new MeshPhysicalMaterial({
      color: spec.color,
      roughness: spec.textures ? 0.6 : spec.roughness,
      clearcoat: spec.clearcoat,
      clearcoatRoughness: 0.35,
    });
    m.name = `floor:${id}`;
    if (spec.textures) {
      void loadTextureSet(spec.textures).then((set) => {
        if (!set) return;
        m.color.set(spec.tint ?? "#ffffff");
        m.map = set.diff;
        m.normalMap = set.nor;
        m.normalScale = new Vector2(spec.normalScale, spec.normalScale);
        m.roughnessMap = set.rough;
        m.roughness = spec.roughness;
        m.needsUpdate = true;
        notify();
      });
    }
    return m;
  });
}

/** Cut faces on top of the walls (dollhouse section) and the facade. */
const WALL_SPECIAL: Record<string, string> = { cap: "#2f3134", outside: "#e9e6df" };

/** Wall finish: a paint, a floor covering used on walls (tiles, marble) or a special face. */
export function wallMaterial(paint = "paint_white"): MeshStandardMaterial {
  if (!WALL_PAINTS[paint] && !WALL_SPECIAL[paint] && FLOORS[paint]) return floorMaterial(paint);
  return cached(`wall:${paint}`, () => {
    const m = new MeshStandardMaterial({
      color: WALL_SPECIAL[paint] ?? WALL_PAINTS[paint] ?? WALL_PAINTS.paint_white,
      roughness: 0.92,
    });
    if (paint === "cap") {
      m.name = "wall:cap";
      return m;
    }
    m.name = `wall:${paint}`;
    void loadTextureSet("plaster").then((set) => {
      if (!set) return;
      // Plaster relief only; the paint colour stays user-controlled.
      m.normalMap = set.nor;
      m.normalScale = new Vector2(0.35, 0.35);
      m.roughnessMap = set.rough;
      m.roughness = 1;
      m.needsUpdate = true;
      notify();
    });
    return m;
  });
}

export const ceilingMaterial = () =>
  cached("ceiling", () => new MeshStandardMaterial({ color: "#fafafa", roughness: 0.95 }));

/** Doors, window frames, railings, baseboards (coloured per vertex) and glass, see joinery.ts. */
export const joineryMaterial = (kind: "solid" | "glass") =>
  cached(`joinery:${kind}`, () => {
    if (kind === "solid")
      return new MeshStandardMaterial({
        name: "joinery:solid",
        vertexColors: true,
        roughness: 0.5,
      });
    // Plain alpha blending: transmission would draw the whole scene again every frame.
    return new MeshPhysicalMaterial({
      name: "joinery:glass",
      color: "#cfe0e2",
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: DoubleSide,
    });
  });

/** Glowing diffuser of a ceiling lamp; emissive intensity follows the lamp level. */
export const lampMaterial = () =>
  cached(
    "lamp",
    () => new MeshStandardMaterial({ color: "#ffffff", emissive: "#fff1d6", emissiveIntensity: 0 }),
  );

export const groundMaterial = () =>
  cached(
    "ground",
    () => new MeshStandardMaterial({ color: GROUND_DAY, roughness: 1, side: DoubleSide }),
  );

/** Sets the glow of every lamp diffuser (0 = off, 1 = full). */
export function setLampLevel(level: number) {
  lampMaterial().emissiveIntensity = level * 6;
}

const GROUND_DAY = "#a5a49e";
const GROUND_NIGHT = "#2c2d2a";
/** Darkens the outdoor ground at night (see Lighting). */
export function setGroundNight(night: boolean) {
  groundMaterial().color.set(night ? GROUND_NIGHT : GROUND_DAY);
}
