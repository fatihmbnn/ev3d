// Plan (metres, y down) → 2D drawing primitives the way architects draw a floor plan:
// wall outlines with gaps at openings, door leaf + swing arc, window glazing lines, room names.
// Shared by the DXF, SVG and PDF fixture writers.

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
const len = (a) => Math.hypot(a.x, a.y);
const unit = (a) => mul(a, 1 / len(a));
/** Same convention as plan-core `perp`: 90° counter-clockwise in plan coordinates. */
const perp = (a) => ({ x: -a.y, y: a.x });

/** Solid wall pieces between openings, along the wall: [{ s, e }] in metres from wall.a. */
function pieces(wall, openings) {
  const L = len(sub(wall.b, wall.a));
  const cuts = openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2])
    .sort((p, q) => p[0] - q[0]);
  const out = [];
  let s = 0;
  for (const [c0, c1] of cuts) {
    if (c0 > s + 1e-6) out.push({ s, e: c0 });
    s = Math.max(s, c1);
  }
  if (L > s + 1e-6) out.push({ s, e: L });
  return { L, list: out };
}

/**
 * Wall outline rectangles. Wall ends are extended by half the thickness so corners and
 * T-junctions overlap (as when each wall is drawn as its own rectangle); opening edges are not.
 */
export function wallRects(plan) {
  const rects = [];
  for (const w of plan.walls) {
    const u = unit(sub(w.b, w.a));
    const n = perp(u);
    const h = w.thickness / 2;
    const { L, list } = pieces(w, plan.openings);
    for (const p of list) {
      const s = p.s <= 1e-6 ? -h : p.s;
      const e = p.e >= L - 1e-6 ? L + h : p.e;
      const a = add(w.a, mul(u, s));
      const b = add(w.a, mul(u, e));
      rects.push({
        wall: w,
        // Centre line of the piece and its thickness (for stroke-based drawings).
        a,
        b,
        thickness: w.thickness,
        corners: [add(a, mul(n, h)), add(b, mul(n, h)), add(b, mul(n, -h)), add(a, mul(n, -h))],
      });
    }
  }
  return rects;
}

/** Door and window symbols (same geometry as the editor's openingSymbol). */
export function openingSymbols(plan) {
  const walls = new Map(plan.walls.map((w) => [w.id, w]));
  const out = [];
  for (const o of plan.openings) {
    const w = walls.get(o.wallId);
    if (!w) continue;
    const u = unit(sub(w.b, w.a));
    const n = perp(u);
    const c = add(w.a, mul(u, o.offset));
    const s = add(c, mul(u, -o.width / 2));
    const e = add(c, mul(u, o.width / 2));
    if (o.type === "window") {
      const g = w.thickness / 2;
      out.push({
        type: "window",
        opening: o,
        wall: w,
        lines: [-g, 0, g].map((k) => [add(s, mul(n, k)), add(e, mul(n, k))]),
      });
      continue;
    }
    if (o.type === "passage" || o.swing === "none") {
      out.push({ type: "passage", opening: o, wall: w });
      continue;
    }
    const hinge = o.swing === "left" ? s : e;
    const free = o.swing === "left" ? e : s;
    const side = o.swingSide === "back" ? -1 : 1;
    const face = mul(n, side * (w.thickness / 2));
    const hingeFace = add(hinge, face);
    const leafEnd = add(hingeFace, mul(n, side * o.width));
    out.push({
      type: "door",
      opening: o,
      wall: w,
      hinge: hingeFace,
      leaf: [hingeFace, leafEnd],
      // Arc from the free end (on the wall face) to the open leaf end, centred on the hinge.
      arc: { center: hingeFace, radius: o.width, from: add(free, face), to: leafEnd },
    });
  }
  return out;
}

/** Room name labels at the polygon centroid. */
export function roomLabels(plan) {
  return plan.rooms.map((r) => {
    let a = 0;
    let cx = 0;
    let cy = 0;
    const p = r.polygon;
    for (let i = 0; i < p.length; i++) {
      const q = p[i];
      const t = p[(i + 1) % p.length];
      const k = q.x * t.y - t.x * q.y;
      a += k;
      cx += (q.x + t.x) * k;
      cy += (q.y + t.y) * k;
    }
    a /= 2;
    return { text: r.name, x: cx / (6 * a), y: cy / (6 * a) };
  });
}

export function planBounds(plan) {
  const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

export { add, len, mul, perp, sub, unit };
