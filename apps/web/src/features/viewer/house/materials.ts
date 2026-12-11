import { DoubleSide, MeshStandardMaterial } from "three";

/**
 * Placeholder PBR colours for material ids until the KTX2 texture library arrives (Faz 3).
 */
const FLOOR_COLORS: Record<string, string> = {
  parquet_oak: "#b88a5b",
  parquet_walnut: "#7a5236",
  tile_white: "#e4e2dc",
  tile_grey: "#a9a8a4",
  marble: "#e8e6e1",
  carpet: "#8c8f94",
};

const cache = new Map<string, MeshStandardMaterial>();

function cached(key: string, make: () => MeshStandardMaterial) {
  let m = cache.get(key);
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m;
}

export function floorMaterial(id: string): MeshStandardMaterial {
  return cached(`floor:${id}`, () => {
    const isTile = id.startsWith("tile") || id === "marble";
    return new MeshStandardMaterial({
      color: FLOOR_COLORS[id] ?? FLOOR_COLORS.parquet_oak,
      roughness: isTile ? 0.35 : 0.6,
    });
  });
}

export const wallMaterial = () =>
  cached("wall", () => new MeshStandardMaterial({ color: "#f2efe9", roughness: 0.9 }));

export const ceilingMaterial = () =>
  cached("ceiling", () => new MeshStandardMaterial({ color: "#fafafa", roughness: 0.95 }));

export const baseboardMaterial = () =>
  cached("baseboard", () => new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 }));

export const groundMaterial = () =>
  cached(
    "ground",
    () => new MeshStandardMaterial({ color: "#dcdcd8", roughness: 1, side: DoubleSide }),
  );
