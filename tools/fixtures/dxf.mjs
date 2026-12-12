// Minimal ASCII DXF (AutoCAD R12 / AC1009) writer for the fixture set. CAD drawings have Y up:
// plan (x, y) is written as (x, -y) times the unit factor.
import { openingSymbols, roomLabels, wallRects } from "./drawing.mjs";

const DEG = 180 / Math.PI;

class DxfWriter {
  lines = [];
  g(code, value) {
    this.lines.push(String(code), typeof value === "number" ? fmt(value) : String(value));
  }
  toString() {
    return this.lines.join("\r\n") + "\r\n";
  }
}
const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/0+$/, ""));

/**
 * @param plan  base plan (metres)
 * @param opt.unit        drawing units per metre (1000 = mm, 100 = cm)
 * @param opt.insunits    $INSUNITS header value, or null to leave it out
 * @param opt.layers      { wall, door, window, text, dims, furniture, frame } layer names
 * @param opt.wallStyle   "polyline" (closed POLYLINE per piece) | "lines" (exploded LINEs)
 * @param opt.doorStyle   "block" (INSERT of a unit door block) | "exploded" (LINE + ARC)
 */
export function planToDxf(plan, opt) {
  const k = opt.unit;
  const P = (p) => ({ x: p.x * k, y: -p.y * k });
  const L = opt.layers;
  const w = new DxfWriter();

  // HEADER
  w.g(0, "SECTION");
  w.g(2, "HEADER");
  w.g(9, "$ACADVER");
  w.g(1, "AC1009");
  if (opt.insunits != null) {
    w.g(9, "$INSUNITS");
    w.g(70, opt.insunits);
  }
  w.g(0, "ENDSEC");

  // TABLES: layers
  const layerNames = [...new Set(["0", ...Object.values(L)])];
  w.g(0, "SECTION");
  w.g(2, "TABLES");
  w.g(0, "TABLE");
  w.g(2, "LAYER");
  w.g(70, layerNames.length);
  for (const name of layerNames) {
    w.g(0, "LAYER");
    w.g(2, name);
    w.g(70, 0);
    w.g(62, 7);
    w.g(6, "CONTINUOUS");
  }
  w.g(0, "ENDTAB");
  w.g(0, "ENDSEC");

  // BLOCKS: a door of unit width, hinge at the origin, leaf along +Y, arc from +X to +Y.
  w.g(0, "SECTION");
  w.g(2, "BLOCKS");
  if (opt.doorStyle === "block") {
    w.g(0, "BLOCK");
    w.g(8, "0");
    w.g(2, "KAPI_TEK");
    w.g(70, 0);
    point(w, 10, { x: 0, y: 0 });
    w.g(3, "KAPI_TEK");
    line(w, "0", { x: 0, y: 0 }, { x: 0, y: 1 });
    arc(w, "0", { x: 0, y: 0 }, 1, 0, 90);
    w.g(0, "ENDBLK");
    w.g(8, "0");
  }
  w.g(0, "ENDSEC");

  // ENTITIES
  w.g(0, "SECTION");
  w.g(2, "ENTITIES");
  for (const r of wallRects(plan)) {
    const c = r.corners.map(P);
    if (opt.wallStyle === "polyline") polyline(w, L.wall, c);
    else for (let i = 0; i < 4; i++) line(w, L.wall, c[i], c[(i + 1) % 4]);
  }
  for (const s of openingSymbols(plan)) {
    if (s.type === "window") {
      for (const [a, b] of s.lines) line(w, L.window, P(a), P(b));
    } else if (s.type === "door") {
      const hinge = P(s.hinge);
      const free = P(s.arc.from);
      const leaf = P(s.leaf[1]);
      if (opt.doorStyle === "block") {
        // Block +X → towards the free end, +Y → leaf; mirror Y when the leaf is clockwise.
        const ux = { x: free.x - hinge.x, y: free.y - hinge.y };
        const uy = { x: leaf.x - hinge.x, y: leaf.y - hinge.y };
        const ccw = ux.x * uy.y - ux.y * uy.x > 0;
        w.g(0, "INSERT");
        w.g(8, L.door);
        w.g(2, "KAPI_TEK");
        point(w, 10, hinge);
        w.g(41, s.opening.width * k);
        w.g(42, (ccw ? 1 : -1) * s.opening.width * k);
        w.g(43, 1);
        w.g(50, Math.atan2(ux.y, ux.x) * DEG);
      } else {
        line(w, L.door, hinge, leaf);
        const a0 = Math.atan2(free.y - hinge.y, free.x - hinge.x) * DEG;
        const a1 = Math.atan2(leaf.y - hinge.y, leaf.x - hinge.x) * DEG;
        // DXF arcs run counter-clockwise from start to end.
        const ccw = (a1 - a0 + 360) % 360 < 180;
        arc(w, L.door, hinge, s.opening.width * k, ccw ? a0 : a1, ccw ? a1 : a0);
      }
    }
  }
  for (const t of roomLabels(plan)) {
    w.g(0, "TEXT");
    w.g(8, L.text);
    point(w, 10, P(t));
    w.g(40, 0.25 * k);
    w.g(1, t.text);
  }
  // Noise the importer must ignore: a furniture rectangle per room and a title frame.
  if (L.furniture) {
    for (const t of roomLabels(plan)) {
      const c = P({ x: t.x + 0.4, y: t.y + 0.5 });
      const s = 0.6 * k;
      polyline(w, L.furniture, [
        c,
        { x: c.x + s, y: c.y },
        { x: c.x + s, y: c.y + s / 2 },
        { x: c.x, y: c.y + s / 2 },
      ]);
    }
  }
  if (L.frame) {
    const xs = plan.walls.flatMap((x) => [x.a.x, x.b.x]);
    const ys = plan.walls.flatMap((x) => [x.a.y, x.b.y]);
    const m = 2;
    const c = [
      { x: Math.min(...xs) - m, y: Math.min(...ys) - m },
      { x: Math.max(...xs) + m, y: Math.min(...ys) - m },
      { x: Math.max(...xs) + m, y: Math.max(...ys) + m },
      { x: Math.min(...xs) - m, y: Math.max(...ys) + m },
    ].map(P);
    for (let i = 0; i < 4; i++) line(w, L.frame, c[i], c[(i + 1) % 4]);
  }
  w.g(0, "ENDSEC");
  w.g(0, "EOF");
  return w.toString();
}

function point(w, code, p) {
  w.g(code, p.x);
  w.g(code + 10, p.y);
  w.g(code + 20, 0);
}
function line(w, layer, a, b) {
  w.g(0, "LINE");
  w.g(8, layer);
  point(w, 10, a);
  point(w, 11, b);
}
function arc(w, layer, c, r, a0, a1) {
  w.g(0, "ARC");
  w.g(8, layer);
  point(w, 10, c);
  w.g(40, r);
  w.g(50, a0);
  w.g(51, a1);
}
function polyline(w, layer, pts) {
  w.g(0, "POLYLINE");
  w.g(8, layer);
  w.g(66, 1);
  point(w, 10, { x: 0, y: 0 });
  w.g(70, 1);
  for (const p of pts) {
    w.g(0, "VERTEX");
    w.g(8, layer);
    point(w, 10, p);
  }
  w.g(0, "SEQEND");
  w.g(8, layer);
}
