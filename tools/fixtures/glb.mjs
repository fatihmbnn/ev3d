// GLB house model writer for the fixture set: wall boxes (with sills under windows and lintels
// over openings) and a floor slab, Y-up. A root transform can put it in other units or height.
import { Document, NodeIO } from "@gltf-transform/core";
import { sub, unit, wallRects } from "./drawing.mjs";

/** Box (24 vertices with normals) from 8 corners: bottom 0–3, top 4–7. */
function boxPrimitive(doc, buffer, material, c) {
  const faces = [
    [0, 1, 2, 3, [0, -1, 0]],
    [4, 7, 6, 5, [0, 1, 0]],
    [0, 4, 5, 1, null],
    [1, 5, 6, 2, null],
    [2, 6, 7, 3, null],
    [3, 7, 4, 0, null],
  ];
  const pos = [];
  const nor = [];
  const idx = [];
  for (const [a, b, cc, d, n0] of faces) {
    const q = [c[a], c[b], c[cc], c[d]];
    let n = n0;
    if (!n) {
      const u = q[1].map((v, i) => v - q[0][i]);
      const v = q[3].map((x, i) => x - q[0][i]);
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1;
      n = n.map((x) => x / l);
    }
    const base = pos.length / 3;
    for (const p of q) {
      pos.push(...p);
      nor.push(...n);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const acc = (type, arr, T) =>
    doc.createAccessor().setType(type).setArray(new T(arr)).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", pos, Float32Array))
    .setAttribute("NORMAL", acc("VEC3", nor, Float32Array))
    .setIndices(acc("SCALAR", idx, Uint32Array))
    .setMaterial(material);
}

/** Corners of a plan quad (x, y) extruded from y0 to y1 → 3D (x, h, y). */
const prism = (quad, y0, y1) => [
  ...quad.map((p) => [p.x, y0, p.y]),
  ...quad.map((p) => [p.x, y1, p.y]),
];

/**
 * @param opt.scale   root node scale (100 = model in centimetres)
 * @param opt.offsetY root node translation along Y, in model units
 */
export async function planToGlb(plan, opt = {}) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const wallMat = doc.createMaterial("duvar").setBaseColorFactor([0.92, 0.91, 0.88, 1]);
  const floorMat = doc.createMaterial("zemin").setBaseColorFactor([0.55, 0.4, 0.28, 1]);
  const mesh = doc.createMesh("ev");

  for (const r of wallRects(plan)) {
    mesh.addPrimitive(boxPrimitive(doc, buffer, wallMat, prism(r.corners, 0, r.wall.height)));
  }
  // Sills under windows and lintels over every opening.
  for (const o of plan.openings) {
    const w = plan.walls.find((x) => x.id === o.wallId);
    const u = unit(sub(w.b, w.a));
    const n = { x: -u.y, y: u.x };
    const h = w.thickness / 2;
    const at = (s, k) => ({ x: w.a.x + u.x * s + n.x * k, y: w.a.y + u.y * s + n.y * k });
    const s0 = o.offset - o.width / 2;
    const s1 = o.offset + o.width / 2;
    const quad = [at(s0, h), at(s1, h), at(s1, -h), at(s0, -h)];
    if (o.sill > 0) mesh.addPrimitive(boxPrimitive(doc, buffer, wallMat, prism(quad, 0, o.sill)));
    const top = o.sill + o.height;
    if (top < w.height)
      mesh.addPrimitive(boxPrimitive(doc, buffer, wallMat, prism(quad, top, w.height)));
  }
  // Floor slab under the whole house, top face at y = 0 (the largest horizontal surface).
  const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
  const m = 0.125;
  const slab = [
    { x: Math.min(...xs) - m, y: Math.min(...ys) - m },
    { x: Math.max(...xs) + m, y: Math.min(...ys) - m },
    { x: Math.max(...xs) + m, y: Math.max(...ys) + m },
    { x: Math.min(...xs) - m, y: Math.max(...ys) + m },
  ];
  mesh.addPrimitive(boxPrimitive(doc, buffer, floorMat, prism(slab, -0.15, 0)));

  const node = doc.createNode("ev").setMesh(mesh);
  const root = doc.createNode("kok").addChild(node);
  if (opt.scale) root.setScale([opt.scale, opt.scale, opt.scale]);
  if (opt.offsetY) root.setTranslation([0, opt.offsetY, 0]);
  doc.createScene("sahne").addChild(root);
  return new NodeIO().writeBinary(doc);
}
