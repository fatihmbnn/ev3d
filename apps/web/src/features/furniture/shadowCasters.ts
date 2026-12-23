import { Box3, Vector3, type BufferGeometry, type Matrix4 } from "three";

interface Part {
  geometry: BufferGeometry;
  matrix: Matrix4;
}

/** How far a part may stick out of the body that casts the shadow for it, metres. */
const TOLERANCE = 0.05;
/** Short legs and plinths below a body stay in its shadow, metres. */
const FEET = 0.12;
/** Share of its bounding box a body must fill: table legs do not stand in for the table top. */
const SOLID = 0.45;

/** Volume enclosed by a mesh (signed tetrahedra; approximate for open meshes), m³. */
export function meshVolume({ geometry, matrix }: Part): number {
  const pos = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const n = index ? index.count : pos.count;
  const p = [new Vector3(), new Vector3(), new Vector3()];
  let six = 0;
  for (let i = 0; i + 2 < n; i += 3) {
    for (let k = 0; k < 3; k++)
      p[k]!.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
    six += p[0]!.dot(p[1]!.cross(p[2]!));
  }
  return Math.abs(six) / 6;
}

/**
 * Which parts of a model cast shadows. Every caster is one more draw per frame; handles, worktops
 * and blankets that lie on a solid body add nothing to its shadow.
 */
export function shadowCasters(parts: readonly Part[]): boolean[] {
  if (parts.length < 2) return parts.map(() => true);
  const boxes = parts.map(({ geometry, matrix }) => {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return new Box3().copy(geometry.boundingBox!).applyMatrix4(matrix);
  });
  const size = boxes.map((b) => {
    const s = b.getSize(new Vector3());
    return s.x * s.y * s.z;
  });
  const solid = parts.map((p, i) => meshVolume(p) > SOLID * size[i]!);
  const covers = (j: number, i: number) => {
    if (!solid[j]) return false;
    const reach = boxes[j]!.clone().expandByScalar(TOLERANCE);
    reach.min.y = boxes[j]!.min.y - FEET - 0.005;
    return reach.containsBox(boxes[i]!);
  };
  // Of two bodies that cover each other the larger one casts.
  const first = (j: number, i: number) =>
    !covers(i, j) || size[j]! > size[i]! || (size[j] === size[i] && j < i);
  return parts.map((_, i) => !parts.some((_, j) => j !== i && covers(j, i) && first(j, i)));
}
