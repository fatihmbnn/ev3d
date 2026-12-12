/** Triangles of a loaded model in its own units (world space of the file, Y up). */
export interface ModelMesh {
  positions: ArrayLike<number>;
  /** Triangle indices; omitted for non-indexed geometry. */
  indices?: ArrayLike<number> | null;
}

export interface ModelAnalysis {
  /** Multiply file units by this to get metres. */
  unitScale: number;
  unitLabel: "m" | "cm" | "mm";
  /** Floor height in file units (top of the largest upward-facing horizontal surface). */
  floorY: number;
  /** Bounds in file units. */
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
  /** Size in metres. */
  size: { x: number; y: number; z: number };
  triangles: number;
}

/**
 * Guesses the units of a building model from its height: a storey or a small house is a few
 * metres tall, so a model hundreds of units tall is in centimetres, thousands in millimetres.
 */
export function guessModelUnits(height: number): {
  unitScale: number;
  unitLabel: "m" | "cm" | "mm";
} {
  if (height > 600) return { unitScale: 0.001, unitLabel: "mm" };
  if (height > 60) return { unitScale: 0.01, unitLabel: "cm" };
  return { unitScale: 1, unitLabel: "m" };
}

/**
 * Bounds, units and floor height of a model (doc §4.7). Upward-facing horizontal area is
 * summed in 1 cm bins; the floor is the lowest bin with at least half the largest area and a
 * quarter of the footprint, else the model's lowest point.
 */
export function analyzeModel(meshes: readonly ModelMesh[]): ModelAnalysis {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const m of meshes) {
    const p = m.positions;
    for (let i = 0; i + 2 < p.length; i += 3) {
      min.x = Math.min(min.x, p[i]!);
      min.y = Math.min(min.y, p[i + 1]!);
      min.z = Math.min(min.z, p[i + 2]!);
      max.x = Math.max(max.x, p[i]!);
      max.y = Math.max(max.y, p[i + 1]!);
      max.z = Math.max(max.z, p[i + 2]!);
    }
  }
  if (!Number.isFinite(min.x)) throw new Error("Modelde geometri yok.");
  const units = guessModelUnits(max.y - min.y);
  const bin = 0.01 / units.unitScale;
  const area = new Map<number, number>();
  let triangles = 0;
  for (const m of meshes) {
    const p = m.positions;
    const count = m.indices ? m.indices.length : p.length / 3;
    const at = (k: number) => (m.indices ? m.indices[k]! : k) * 3;
    for (let k = 0; k + 2 < count; k += 3) {
      triangles++;
      const a = at(k);
      const b = at(k + 1);
      const c = at(k + 2);
      const ux = p[b]! - p[a]!;
      const uy = p[b + 1]! - p[a + 1]!;
      const uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!;
      const vy = p[c + 1]! - p[a + 1]!;
      const vz = p[c + 2]! - p[a + 2]!;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const n = Math.hypot(nx, ny, nz);
      if (n === 0 || ny / n < 0.98) continue; // only upward-facing, horizontal triangles
      const y = (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3;
      const key = Math.round(y / bin);
      area.set(key, (area.get(key) ?? 0) + n / 2);
    }
  }
  // The lowest surface with at least half the largest area: a roof or a ceiling slab can be
  // as large as the floor, and the floor is below them. Only surfaces covering a quarter of
  // the footprint count; otherwise (walls without a slab: only wall tops face up) the
  // model's lowest point is the floor.
  const largest = Math.max(0, ...area.values());
  const footprint = (max.x - min.x) * (max.z - min.z);
  let floorY = min.y;
  for (const [key, a] of [...area.entries()].sort((p, q) => p[0] - q[0])) {
    if (a >= largest * 0.5 && a >= footprint * 0.25) {
      floorY = key * bin;
      break;
    }
  }
  const s = units.unitScale;
  return {
    ...units,
    floorY,
    min,
    max,
    size: { x: (max.x - min.x) * s, y: (max.y - min.y) * s, z: (max.z - min.z) * s },
    triangles,
  };
}
