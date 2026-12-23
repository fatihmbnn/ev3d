import {
  insetRoomPolygon,
  pointInPolygon,
  type Floor,
  type Room,
  type Vec2,
  type DrawnFurniture,
  type DrawnKind,
} from "@ev3d/plan-core";
import { components } from "./railings";
import { createRaster, dilate, erode, type Raster } from "./raster";

/*
 * Furniture symbols of a plan drawing → what they are, where they stand and which way they face.
 *
 * Symbols differ from drafter to drafter, but their outlines have real sizes: a double bed is
 * 1.4–2 m wide with pillows at one end, a counter is 60 cm deep with a sink and a hob in it. So
 * every room is searched for rectangles and ovals whose sides are drawn (or lie on a wall), each
 * one is scored against the kinds of furniture it could be (size, what is drawn inside, wall
 * contact, room type), and the best explanation that does not overlap a better one is kept.
 */

export type SymbolKind = DrawnKind;

/** A recognised symbol in plan metres. */
export interface DrawnItem extends DrawnFurniture {
  /** 0–1: how sure the recognition is. */
  score: number;
  roomId: string;
}

export interface SymbolInput {
  /** Thin-line mask in the plan's (deskewed) frame. */
  lines: Raster;
  /** Mask pixels per plan metre. */
  ppm: number;
  floor: Pick<Floor, "walls" | "openings" | "rooms">;
  /** Boxes of known texts (mask px), blanked before the search. */
  texts?: readonly { x0: number; y0: number; x1: number; y1: number }[];
}

type Side = "left" | "right" | "top" | "bottom";
const SIDES: Side[] = ["left", "right", "top", "bottom"];
/** Outward direction of a rectangle side in plan axes (y down). */
const OUT: Record<Side, Vec2> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};
const OPPOSITE: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Drawn rectangle (m), which sides touch a wall. */
interface Rect extends Box {
  contact: Record<Side, boolean>;
  /** Sides with a line of their own (the others are the wall face). */
  drawn: number;
  /** Cover of the weakest of those lines: true outlines run from corner to corner. */
  cover: number;
}

/** Area enclosed by lines (m). */
interface Cell extends Box {
  /** Share of its bounding box the area fills. */
  fill: number;
  area: number;
  oval: boolean;
}

/** Straight back and round front, as toilets and basins are drawn in CAD blocks. */
interface DShape extends Box {
  back: Side;
  /** Something small is drawn inside (a drain or a tap). */
  dot: boolean;
}

interface Hypothesis {
  kind: SymbolKind;
  box: Box & { drawn?: number; cover?: number };
  front: Side;
  score: number;
  /** Items that belong to it (chairs of a table, sink and hob of a counter). */
  parts?: Hypothesis[];
}

const W = (b: Box) => b.x1 - b.x0;
const H = (b: Box) => b.y1 - b.y0;
const area = (b: Box) => Math.max(0, W(b)) * Math.max(0, H(b));
const inter = (a: Box, b: Box): Box => ({
  x0: Math.max(a.x0, b.x0),
  y0: Math.max(a.y0, b.y0),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
});
const overlap = (a: Box, b: Box) => {
  const i = inter(a, b);
  return i.x1 > i.x0 && i.y1 > i.y0 ? area(i) : 0;
};
const inside = (a: Box, b: Box, tol = 0.03) =>
  a.x0 >= b.x0 - tol && a.y0 >= b.y0 - tol && a.x1 <= b.x1 + tol && a.y1 <= b.y1 + tol;
const between = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
const centre = (b: Box): Vec2 => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });

/** Length of a side and extent of the box away from it. */
const along = (b: Box, s: Side) => (s === "left" || s === "right" ? H(b) : W(b));
const across = (b: Box, s: Side) => (s === "left" || s === "right" ? W(b) : H(b));
/** Distance of a contained box from a side of its container. */
const gapTo = (c: Box, b: Box, s: Side) =>
  s === "left"
    ? c.x0 - b.x0
    : s === "right"
      ? b.x1 - c.x1
      : s === "top"
        ? c.y0 - b.y0
        : b.y1 - c.y1;

/** Everything the scoring rules can look at in one room. */
interface Scene {
  /** Floor boards were drawn (and wiped) here: a lone line may be what is left of one. */
  boards: boolean;
  /** Further cells that only close when gaps of a pixel or two are bridged. */
  seats: Cell[];
  room: Room;
  rects: Rect[];
  /** Outlines whose front line stops short of the room corner: second legs of L counters. */
  legs: Rect[];
  cells: Cell[];
  dShapes: DShape[];
  /** Bounding boxes of the connected line work. */
  tangles: Box[];
  /** Share of ink pixels inside a box (m), its border left out. */
  ink: (b: Box, margin?: number) => number;
  /** Share of a straight line covered by ink. */
  stroke: (a: Vec2, b: Vec2) => number;
  /** Distance from a box side straight ahead to the room's wall face (m). */
  wallGap: (b: Box, s: Side) => number;
}

// ---------------------------------------------------------------------------
// Rectangles, cells
// ---------------------------------------------------------------------------

/** Wall bodies and door swings painted out, known texts blanked. */
function furnitureLines(input: SymbolInput): Raster {
  const { lines, ppm, floor } = input;
  const { width: w, height: h } = lines;
  const out = { width: w, height: h, data: lines.data.slice() };
  const clear = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi >= 0 && yi >= 0 && xi < w && yi < h) out.data[yi * w + xi] = 0;
  };
  const clearBox = (b: Box) => {
    for (let y = Math.floor(b.y0); y <= Math.ceil(b.y1); y++)
      for (let x = Math.floor(b.x0); x <= Math.ceil(b.x1); x++) clear(x, y);
  };
  // Scan dust: specks that touch nothing (the corners of thin curves touch diagonally).
  for (const c of components(lines, 1)) {
    if (c.pixels.length > 4) continue;
    const own = new Set(c.pixels);
    const touches = c.pixels.some((i) =>
      [-w - 1, -w + 1, w - 1, w + 1].some((d) => lines.data[i + d] === 1 && !own.has(i + d)),
    );
    if (!touches) for (const i of c.pixels) out.data[i] = 0;
  }
  for (const wall of floor.walls) {
    const pad = wall.thickness / 2 + 0.03;
    clearBox({
      x0: (Math.min(wall.a.x, wall.b.x) - pad) * ppm,
      x1: (Math.max(wall.a.x, wall.b.x) + pad) * ppm,
      y0: (Math.min(wall.a.y, wall.b.y) - pad) * ppm,
      y1: (Math.max(wall.a.y, wall.b.y) + pad) * ppm,
    });
  }
  // Door leaves and arcs: a band around the quarter circle and the leaf on the swing side.
  for (const o of floor.openings) {
    if (o.type !== "door" && o.type !== "balcony_door") continue;
    const wall = floor.walls.find((x) => x.id === o.wallId);
    if (!wall) continue;
    const L = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) || 1;
    const d = { x: (wall.b.x - wall.a.x) / L, y: (wall.b.y - wall.a.y) / L };
    const atStart = o.swing !== "right";
    const s = o.offset + (atStart ? -1 : 1) * (o.width / 2);
    const hinge = { x: wall.a.x + d.x * s, y: wall.a.y + d.y * s };
    const free = atStart ? d : { x: -d.x, y: -d.y };
    const k = o.swingSide === "back" ? -1 : 1;
    const n = { x: -d.y * k, y: d.x * k };
    // The drawn arc: hinge and radius near the measured door that most ink lies on. Only that
    // stroke is wiped, so a washer or cabinet right beside the door keeps its outline.
    const at = (h0: number, r: number, a: number) => {
      const c = Math.cos((a * Math.PI) / 180);
      const q = Math.sin((a * Math.PI) / 180);
      return {
        x: (hinge.x + free.x * (h0 + c * r) + n.x * q * r) * ppm,
        y: (hinge.y + free.y * (h0 + c * r) + n.y * q * r) * ppm,
      };
    };
    const inked = (x: number, y: number) =>
      lines.data[Math.round(y) * w + Math.round(x)] === 1 && x >= 0 && x < w && y >= 0 && y < h;
    let best = { hit: 0, h0: 0, r: o.width };
    for (let h0 = -0.1; h0 <= 0.101; h0 += 0.5 / ppm)
      for (let r = o.width * 0.86; r <= o.width * 1.14; r += 0.5 / ppm) {
        let hit = 0;
        for (let a = 14; a <= 88; a += 2) {
          const q = at(h0, r, a);
          if (inked(q.x, q.y)) hit++;
        }
        if (hit > best.hit) best = { hit, h0, r };
      }
    if (best.hit < 19) continue; // no arc drawn: nothing to wipe
    const pen = 2.2 / ppm;
    for (let a = -2; a <= 92; a += 0.4)
      for (let r = best.r - pen; r <= best.r + pen; r += 0.5 / ppm) {
        const q = at(best.h0, r, a);
        clear(q.x, q.y);
      }
    for (let r = 0; r <= best.r + pen; r += 0.6 / ppm)
      for (let k0 = -0.05; k0 <= 0.05; k0 += 0.6 / ppm) {
        const q = at(best.h0 + k0, r, 90);
        clear(q.x, q.y);
      }
  }
  // Letters are strokes of their own inside the text's box; furniture lines that pass through a
  // label stay whole.
  const texts = (input.texts ?? []).map((t) => {
    const pad = 1 + 0.3 * Math.min(t.x1 - t.x0, t.y1 - t.y0);
    return { x0: t.x0 - pad, y0: t.y0 - pad, x1: t.x1 + pad, y1: t.y1 + pad };
  });
  if (texts.length)
    for (const c of components(out, 1))
      if (texts.some((t) => inside(c.box, t, 0))) for (const i of c.pixels) out.data[i] = 0;
  return out;
}

/**
 * Floor hatching (deck boards, tile joints): many long parallel strokes at even distances. They
 * are wiped inside the room so the symbols drawn over them stand free. Pixels that belong to a
 * crossing stroke are kept.
 */
function wipeHatching(ink: Raster, ppm: number): boolean {
  let wiped = false;
  const { width: w, height: h, data } = ink;
  const minRun = 0.12 * ppm;
  for (const axis of ["h", "v"] as const) {
    const n = axis === "h" ? h : w;
    const m = axis === "h" ? w : h;
    if (m < 1.2 * ppm) continue;
    const idx = (i: number, j: number) => (axis === "h" ? i * w + j : j * w + i);
    const runs: { i: number; s: number; e: number }[] = [];
    const cover = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = -1;
      for (let j = 0; j <= m; j++) {
        if (j < m && data[idx(i, j)]) {
          if (s < 0) s = j;
        } else if (s >= 0) {
          if (j - s >= minRun) {
            runs.push({ i, s, e: j - 1 });
            cover[i]! += (j - s) / m;
          }
          s = -1;
        }
      }
    }
    // One entry per line: neighbouring rows are the same stroke. Lines may be interrupted by
    // furniture and texts, and a few may be missing altogether.
    const onLine = (i: number) => cover[i]! > 0.2;
    const lines: number[] = [];
    for (let i = 0; i < n; i++) if (onLine(i) && !(i > 0 && onLine(i - 1))) lines.push(i);
    // Hatching runs across the room at one pitch; the edges of furniture lie anywhere.
    const weight = (i: number) =>
      Math.min(1, Math.max(cover[i]!, cover[i + 1] ?? 0, cover[i + 2] ?? 0) / 0.45);
    const grid = lines.length >= 5 ? latticeOf(lines, weight, 0.07 * ppm, 0.5 * ppm) : null;
    if (!grid || grid.lines.length < 5 || grid.lines.filter((i) => weight(i) >= 1).length < 3)
      continue;
    // Boards fill the room: a few edges that happen to fit a fine grid leave most of it empty.
    const places = (grid.lines[grid.lines.length - 1]! - grid.lines[0]!) / grid.pitch + 1;
    if (grid.lines.length < 0.4 * places) continue;
    const hatch = new Uint8Array(n);
    for (const i of grid.lines) for (let k = i; k < n && onLine(k); k++) hatch[k] = 1;
    /**
     * An edge of furniture may lie on a board line: two strokes that end at the line on the same
     * side are the corners of an outline, and the line between them is its edge.
     */
    const markEdges = (line: number) => {
      const near = Math.max(4, Math.round(0.09 * ppm));
      const far = Math.max(near + 5, Math.round(0.2 * ppm));
      const reach = (j: number, dir: 1 | -1) => {
        let hit = 0;
        for (let d = near; d <= far; d++) {
          const i = line + dir * d;
          if (i < 0 || i >= n) return 0;
          if ([j - 1, j, j + 1].some((q) => q >= 0 && q < m && data[idx(i, q)])) hit++;
        }
        return hit / (far - near + 1);
      };
      for (const side of [1, -1] as const) {
        /** Rows where a stroke meets the line; `open` when it ends there. */
        const meets: { j: number; open: boolean }[] = [];
        for (let j = 0; j < m; j++) {
          if (reach(j, side) <= 0.9) continue;
          const open = reach(j, (side * -1) as 1 | -1) < 0.3;
          const last = meets[meets.length - 1];
          if (last && last.open === open && j - last.j <= 4) last.j = j;
          else meets.push({ j, open });
        }
        for (let k = 0; k + 1 < meets.length; k++) {
          const [a, b] = [meets[k]!, meets[k + 1]!];
          // A chair ends at its table: a corner at one end, the table's edge at the other.
          if (!(a.open && b.open) && !((a.open || b.open) && b.j - a.j < 0.7 * ppm)) continue;
          let hit = 0;
          for (let j = a.j; j <= b.j; j++)
            if ([-1, 0, 1, 2].some((d) => line + d >= 0 && line + d < n && data[idx(line + d, j)]))
              hit++;
          if (hit < 0.85 * (b.j - a.j)) continue;
          for (let j = Math.max(0, a.j - 3); j <= Math.min(m - 1, b.j + 3); j++)
            for (const d of [-1, 0, 1, 2])
              if (line + d >= 0 && line + d < n) edges[idx(line + d, j)] = 1;
        }
      }
    };
    wiped = true;
    const edges = new Uint8Array(w * h);
    for (const i of grid.lines) markEdges(i);
    for (const r of runs) {
      // The darkest row of the line only: the edge of a chair may run right beside it.
      const best = Math.max(cover[r.i - 1] ?? 0, cover[r.i]!, cover[r.i + 1] ?? 0);
      if (!hatch[r.i] || cover[r.i]! < 0.8 * best) continue;
      for (let j = Math.max(0, r.s - 1); j <= Math.min(m - 1, r.e + 1); j++) {
        const crossing =
          r.i > 2 && r.i < n - 3 && data[idx(r.i - 3, j)] === 1 && data[idx(r.i + 3, j)] === 1;
        if (!crossing && !edges[idx(r.i, j)]) data[idx(r.i, j)] = 0;
      }
    }
    // Small holes left in the edges that were kept.
    const hole = Math.max(3, Math.round(0.06 * ppm));
    for (let i = 0; i < n; i++) {
      if (!hatch[i]) continue;
      let last = -1;
      for (let j = 0; j < m; j++) {
        if (!data[idx(i, j)]) continue;
        if (
          last >= 0 &&
          j - last > 1 &&
          j - last <= hole &&
          edges[idx(i, last)] &&
          edges[idx(i, j)]
        )
          for (let k = last + 1; k < j; k++) data[idx(i, k)] = 1;
        last = j;
      }
    }
  }
  // Close the nicks the wiping left in the outlines that crossed the lines.
  if (wiped) data.set(erode(dilate(ink, 1), 1).data);
  return wiped;
}

/**
 * The evenly spaced lines among `lines` (sorted positions, px): the pitch and offset that explain
 * the most line weight beyond what would fall on such a grid by chance. Boards may be missing.
 */
function latticeOf(
  lines: readonly number[],
  weight: (i: number) => number,
  least: number,
  most: number,
): { pitch: number; lines: number[] } | null {
  const span = lines[lines.length - 1]! - lines[0]!;
  const total = lines.reduce((s, i) => s + weight(i), 0);
  let best: { pitch: number; lines: number[]; gain: number } | null = null;
  for (let pitch = Math.max(5, least); pitch <= most; pitch *= 1 + 0.6 / Math.max(50, span)) {
    const tol = Math.max(1.3, 0.05 * pitch);
    const chance = (2 * tol + 1) / pitch;
    if (chance > 0.6) continue;
    for (const from of lines) {
      const off = (i: number) => Math.abs(i - from - Math.round((i - from) / pitch) * pitch);
      let sum = 0;
      for (const i of lines) if (off(i) <= tol) sum += weight(i);
      const gain = sum - chance * total;
      if (sum < 0.55 * total || gain < 2.2 || (best && gain <= best.gain)) continue;
      best = { pitch, gain, lines: lines.filter((i) => off(i) <= tol) };
    }
  }
  return best;
}

/** Drawn by hand: long strokes exist only when neighbouring rows are taken together. */
function isUnsteady(ink: Raster, thick: Raster, least: number): boolean {
  const { width: w, height: h } = ink;
  /** Pixels on straight runs, counted once per stroke (rows of a thick stroke are averaged out). */
  const onRuns = (r: Raster) => {
    const hit = new Uint8Array(w * h);
    const scan = (n: number, m: number, idx: (i: number, j: number) => number) => {
      for (let i = 0; i < n; i++) {
        let run = 0;
        for (let j = 0; j <= m; j++) {
          if (j < m && r.data[idx(i, j)]) run++;
          else {
            if (run >= least) for (let k = j - run; k < j; k++) hit[idx(i, k)] = 1;
            run = 0;
          }
        }
      }
    };
    scan(h, w, (i, j) => i * w + j);
    scan(w, h, (i, j) => j * w + i);
    let n = 0;
    for (let i = 0; i < w * h; i++) if (hit[i] && ink.data[i]) n++;
    return n;
  };
  const steady = onRuns(ink);
  const all = onRuns(thick);
  return all > 4 * least && steady < 0.6 * all;
}

/** Axis-aligned inner faces of a room: the lines furniture stands against. */
interface Face {
  axis: "h" | "v";
  c: number;
  s: number;
  e: number;
}

function roomFaces(room: Room, floor: SymbolInput["floor"]): Face[] {
  const inner = insetRoomPolygon(room.polygon, floor.walls);
  return inner.flatMap((p, i): Face[] => {
    const q = inner[(i + 1) % inner.length]!;
    // Hand-measured and photographed walls are a degree off.
    const slack = Math.max(0.02, 0.018 * Math.hypot(p.x - q.x, p.y - q.y));
    if (Math.abs(p.x - q.x) < slack)
      return [
        { axis: "v" as const, c: (p.x + q.x) / 2, s: Math.min(p.y, q.y), e: Math.max(p.y, q.y) },
      ];
    if (Math.abs(p.y - q.y) < slack)
      return [
        { axis: "h" as const, c: (p.y + q.y) / 2, s: Math.min(p.x, q.x), e: Math.max(p.x, q.x) },
      ];
    return [];
  });
}

const MAX_SIDE = 4.6;
const MIN_SIDE = 0.26;

function buildScene(room: Room, input: SymbolInput, mask: Raster): Scene {
  const { ppm, floor } = input;
  const inner = insetRoomPolygon(room.polygon, floor.walls);
  const pad = 0.05;
  const bx: Box = {
    x0: Math.min(...inner.map((p) => p.x)) - pad,
    y0: Math.min(...inner.map((p) => p.y)) - pad,
    x1: Math.max(...inner.map((p) => p.x)) + pad,
    y1: Math.max(...inner.map((p) => p.y)) + pad,
  };
  const ox = Math.max(0, Math.floor(bx.x0 * ppm));
  const oy = Math.max(0, Math.floor(bx.y0 * ppm));
  const w = Math.max(1, Math.min(mask.width, Math.ceil(bx.x1 * ppm)) - ox);
  const h = Math.max(1, Math.min(mask.height, Math.ceil(bx.y1 * ppm)) - oy);
  const ink = createRaster(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) ink.data[y * w + x] = mask.data[(y + oy) * mask.width + x + ox]!;
  const boards = wipeHatching(ink, ppm);
  const px = (v: number, o: number) => v * ppm - o;
  const mx = (v: number) => (v + ox) / ppm;
  const my = (v: number) => (v + oy) / ppm;

  // Running sums of the slightly thickened lines along rows and columns: side cover in O(1).
  const thick = dilate(ink, 1);
  const unsteady = isUnsteady(ink, thick, Math.round(0.35 * ppm));
  const r = Math.max(1, Math.round((unsteady ? 0.035 : 0.018) * ppm));
  const pen = dilate(ink, Math.max(1, Math.round(0.018 * ppm)));
  const fat = dilate(ink, r);
  const rows = new Int32Array((w + 1) * h);
  const cols = new Int32Array((h + 1) * w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      rows[y * (w + 1) + x + 1] = rows[y * (w + 1) + x]! + fat.data[y * w + x]!;
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h; y++)
      cols[x * (h + 1) + y + 1] = cols[x * (h + 1) + y]! + fat.data[y * w + x]!;
  /** Cover of a side, its (possibly rounded) corners left out. */
  const coverH = (y: number, x0: number, x1: number) => {
    const t = Math.min((x1 - x0) * 0.2, 0.09 * ppm);
    const a = Math.max(0, Math.round(x0 + t));
    const b = Math.min(w, Math.round(x1 - t) + 1);
    const yi = Math.round(y);
    return yi < 0 || yi >= h || b <= a
      ? 0
      : (rows[yi * (w + 1) + b]! - rows[yi * (w + 1) + a]!) / (b - a);
  };
  const coverV = (x: number, y0: number, y1: number) => {
    const t = Math.min((y1 - y0) * 0.2, 0.09 * ppm);
    const a = Math.max(0, Math.round(y0 + t));
    const b = Math.min(h, Math.round(y1 - t) + 1);
    const xi = Math.round(x);
    return xi < 0 || xi >= w || b <= a
      ? 0
      : (cols[xi * (h + 1) + b]! - cols[xi * (h + 1) + a]!) / (b - a);
  };

  const faces = roomFaces(room, floor);
  const onFace = (axis: "h" | "v", c: number, s: number, e: number, tol: number) => {
    let cov = 0;
    for (const f of faces)
      if (f.axis === axis && Math.abs(f.c - c) <= tol)
        cov += Math.max(0, Math.min(f.e, e) - Math.max(f.s, s));
    return cov >= 0.7 * (e - s);
  };

  // Positions of straight strokes (≥ 20 cm), and the wall faces themselves.
  const minRun = Math.max(6, Math.round(0.2 * ppm));
  const strokes = (axis: "h" | "v", src: Raster): number[] => {
    const n = axis === "h" ? h : w;
    const m = axis === "h" ? w : h;
    const at = (i: number, j: number) =>
      axis === "h" ? src.data[i * w + j]! : src.data[j * w + i]!;
    const strength = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      let run = 0;
      let gap = 0;
      for (let j = 0; j <= m; j++) {
        if (j < m && at(i, j)) {
          run += 1 + gap;
          gap = 0;
        } else if (j < m && run && gap < 2) gap++;
        else {
          if (run >= minRun) strength[i]! += run;
          run = 0;
          gap = 0;
        }
      }
    }
    // Centre of every group of neighbouring rows with strokes.
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!strength[i]) continue;
      let sum = 0;
      let acc = 0;
      let k = i;
      for (; k < n && strength[k]; k++) {
        sum += strength[k]!;
        acc += strength[k]! * k;
      }
      out.push(acc / sum);
      // Lines a few pixels apart run together: each of them is a position of its own.
      if (k - i > 5)
        for (let q = i; q < k; q++) {
          const v = strength[q]!;
          if (v < (strength[q - 1] ?? 0) || v < (strength[q + 1] ?? 0) || v < 2 * minRun) continue;
          if (!out.some((o) => Math.abs(o - q) < 2)) out.push(q);
        }
      i = k;
    }
    return out;
  };
  const positions = (axis: "h" | "v"): number[] => {
    const out = strokes(axis, ink);
    // Strokes that wander over a few rows (a pen, a noisy scan) show when neighbouring rows are
    // taken together.
    for (const v of strokes(axis, thick)) if (!out.some((q) => Math.abs(q - v) < 2.5)) out.push(v);
    for (const f of faces)
      if (f.axis === axis) {
        const c = px(f.c, axis === "h" ? oy : ox);
        if (!out.some((v) => Math.abs(v - c) < 2)) out.push(c);
      }
    return out.sort((a, b) => a - b);
  };
  const xs = positions("v");
  const ys = positions("h");

  const SIDE_COVER = 0.78;
  const minS = MIN_SIDE * ppm;
  const maxS = MAX_SIDE * ppm;
  const rects: Rect[] = [];
  const legs: Rect[] = [];
  /** Drawn except for a corner that another leg of the counter takes. */
  const cornerS = 0.62 * ppm;
  const legH = (y: number, x0: number, x1: number) =>
    x1 - x0 > 1.9 * cornerS &&
    (coverH(y, x0 + cornerS, x1) >= 0.9 || coverH(y, x0, x1 - cornerS) >= 0.9);
  const legV = (x: number, y0: number, y1: number) =>
    y1 - y0 > 1.9 * cornerS &&
    (coverV(x, y0 + cornerS, y1) >= 0.9 || coverV(x, y0, y1 - cornerS) >= 0.9);
  const vSide = (x: number, y0: number, y1: number, cover = coverV(x, y0, y1)) => ({
    cover,
    drawn: cover >= SIDE_COVER,
    wall: onFace("v", mx(x), my(y0), my(y1), 0.05),
  });
  const hSide = (y: number, x0: number, x1: number, cover = coverH(y, x0, x1)) => ({
    cover,
    drawn: cover >= SIDE_COVER,
    wall: onFace("h", my(y), mx(x0), mx(x1), 0.05),
  });
  const kitchen = room.type === "kitchen";
  const rectOf = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    drawn: number,
    cover = 1,
  ): Rect => {
    const box = { x0: mx(x0), x1: mx(x1), y0: my(y0), y1: my(y1) };
    return {
      ...box,
      drawn,
      cover,
      contact: {
        left: onFace("v", box.x0, box.y0, box.y1, 0.12),
        right: onFace("v", box.x1, box.y0, box.y1, 0.12),
        top: onFace("h", box.y0, box.x0, box.x1, 0.12),
        bottom: onFace("h", box.y1, box.x0, box.x1, 0.12),
      },
    };
  };
  for (let a = 0; a < ys.length; a++) {
    for (let b = a + 1; b < ys.length; b++) {
      const y0 = ys[a]!;
      const y1 = ys[b]!;
      if (y1 - y0 < minS) continue;
      if (y1 - y0 > maxS) break;
      const sides = xs.map((x) => ({ x, ...vSide(x, y0, y1) })).filter((s) => s.drawn || s.wall);
      for (let i = 0; i < sides.length; i++) {
        for (let j = i + 1; j < sides.length; j++) {
          const x0 = sides[i]!.x;
          const x1 = sides[j]!.x;
          if (x1 - x0 < minS) continue;
          if (x1 - x0 > maxS) break;
          const top = hSide(y0, x0, x1);
          const bottom = hSide(y1, x0, x1);
          const closed = (v: { drawn: boolean; wall: boolean }) => v.drawn || v.wall;
          if (!closed(top) || !closed(bottom)) {
            const front = closed(top) ? y1 : y0;
            if (kitchen && (closed(top) || closed(bottom)) && legH(front, x0, x1))
              legs.push(rectOf(x0, y0, x1, y1, 2));
            continue;
          }
          const lines = [sides[i]!, sides[j]!, top, bottom].filter((v) => v.drawn);
          const drawn = lines.length;
          // Two drawn sides at least: a corner of the room alone is no furniture. One line is
          // enough across a niche, where walls close the other three sides.
          const walls = [sides[i]!, sides[j]!, top, bottom].filter((v) => v.wall).length;
          if (drawn < 2 && !(drawn === 1 && walls === 3)) continue;
          const mid = { x: mx((x0 + x1) / 2), y: my((y0 + y1) / 2) };
          if (!pointInPolygon(mid, room.polygon)) continue;
          rects.push(rectOf(x0, y0, x1, y1, drawn, Math.min(1, ...lines.map((v) => v.cover))));
        }
      }
    }
  }

  // White areas closed off by lines; the open floor is the one that is not furniture.
  // What stands against a wall is closed by it: the strip wiped along the wall is no way out.
  const blank = createRaster(w, h);
  // Seats: a chair's sides may stop a pixel or two short of the table they are pushed under.
  const closed = erode(dilate(ink, 1), 1);
  const seatBlank = createRaster(w, h);
  const atFace = (x: number, y: number) =>
    faces.some((f) => {
      const [c, t] = f.axis === "v" ? [mx(x), my(y)] : [my(y), mx(x)];
      return Math.abs(c - f.c) < 0.055 && t > f.s - 0.01 && t < f.e + 0.01;
    });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (ink.data[i] || !pointInPolygon({ x: mx(x), y: my(y) }, inner) || atFace(x, y)) continue;
      blank.data[i] = 1;
      if (!closed.data[i]) seatBlank.data[i] = 1;
    }
  const roomArea = blank.data.reduce((s, v) => s + v, 0) / ppm ** 2;
  const cellsOf = (area0: Raster) =>
    components(area0, Math.max(12, 0.0012 * ppm * ppm)).map((c): Cell => {
      const box = {
        x0: mx(c.box.x0 - 1),
        y0: my(c.box.y0 - 1),
        x1: mx(c.box.x1 + 1),
        y1: my(c.box.y1 + 1),
      };
      const a = c.pixels.length / ppm ** 2;
      return { ...box, area: a, fill: a / Math.max(1e-6, area(box)), oval: false };
    });
  const cells = cellsOf(blank);
  const seats = cellsOf(seatBlank).filter(
    (c) =>
      between(area(c), 0.06, 0.4) &&
      c.fill > 0.75 &&
      !cells.some((o) => overlap(o, c) > 0.8 * Math.max(area(o), area(c))),
  );
  for (const c of cells) {
    // Oval: lines all along the ellipse of the bounding box, and nothing in its corners.
    const m = centre(c);
    if (Math.min(W(c), H(c)) < 0.07 || c.fill > 0.86) continue;
    let hit = 0;
    const N = 40;
    for (let k = 0; k < N; k++) {
      const t = (k / N) * 2 * Math.PI;
      const x = Math.round(px(m.x + (W(c) / 2) * Math.cos(t), ox));
      const y = Math.round(px(m.y + (H(c) / 2) * Math.sin(t), oy));
      if (x >= 0 && y >= 0 && x < w && y < h && fat.data[y * w + x]) hit++;
    }
    c.oval = hit >= 0.85 * N;
  }

  // D shapes: two filled corners at the back, two empty ones at the front.
  const dShapes: DShape[] = [];
  for (const c of cells) {
    if (!between(W(c), 0.28, 0.62) || !between(H(c), 0.28, 0.62)) continue;
    if (!between(c.fill, 0.7, 0.96)) continue;
    const m = centre(c);
    const pixel = (sx: number, sy: number, t: number) => {
      const x = Math.round(px(m.x + (sx * W(c) * (1 - t)) / 2, ox));
      const y = Math.round(px(m.y + (sy * H(c) * (1 - t)) / 2, oy));
      return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1;
    };
    /** Share of the way from a corner to the middle at which the outline is met. */
    const outer = (sx: number, sy: number) => {
      for (let t = 0; t < 0.6; t += 0.02) {
        const i = pixel(sx, sy, t);
        if (i >= 0 && fat.data[i]) return t;
      }
      return 1;
    };
    /** The same from the inside: thick outlines cover the corner whether it is round or not. */
    const inner = (sx: number, sy: number) => {
      for (let t = 0.6; t > 0; t -= 0.02) {
        const i = pixel(sx, sy, t);
        if (i < 0 || ink.data[i]) return t;
      }
      return 0;
    };
    const backOf = (depth: (sx: number, sy: number) => number, round: number, apart: number) => {
      const [tl, tr, bl, br] = [depth(-1, -1), depth(1, -1), depth(-1, 1), depth(1, 1)];
      const ends: [Side, number, number][] = [
        ["top", Math.max(tl, tr), Math.min(bl, br)],
        ["bottom", Math.max(bl, br), Math.min(tl, tr)],
        ["left", Math.max(tl, bl), Math.min(tr, br)],
        ["right", Math.max(tr, br), Math.min(tl, bl)],
      ];
      return ends.find(([, b, f]) => f >= round && f < 0.45 && b <= f - apart)?.[0];
    };
    const back = backOf(outer, 0.1, 0.055) ?? backOf(inner, 0.16, 0.1);
    if (!back) continue;
    // Ink well inside the outline that the fill does not reach.
    let dots = 0;
    for (let y = Math.round(px(c.y0 + 0.08, oy)); y < px(c.y1 - 0.08, oy); y++)
      for (let x = Math.round(px(c.x0 + 0.08, ox)); x < px(c.x1 - 0.08, ox); x++)
        if (x >= 0 && y >= 0 && x < w && y < h) dots += ink.data[y * w + x]!;
    c.oval = false;
    dShapes.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, back, dot: dots >= 4 });
  }

  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      sum[(y + 1) * (w + 1) + x + 1] =
        ink.data[y * w + x]! +
        sum[y * (w + 1) + x + 1]! +
        sum[(y + 1) * (w + 1) + x]! -
        sum[y * (w + 1) + x]!;
  const inkOf = (b: Box, margin = 0.04) => {
    const x0 = Math.min(w, Math.max(0, Math.round(px(b.x0 + margin, ox))));
    const x1 = Math.min(w, Math.max(0, Math.round(px(b.x1 - margin, ox))));
    const y0 = Math.min(h, Math.max(0, Math.round(px(b.y0 + margin, oy))));
    const y1 = Math.min(h, Math.max(0, Math.round(px(b.y1 - margin, oy))));
    if (x1 <= x0 || y1 <= y0) return 0;
    const s =
      sum[y1 * (w + 1) + x1]! -
      sum[y0 * (w + 1) + x1]! -
      sum[y1 * (w + 1) + x0]! +
      sum[y0 * (w + 1) + x0]!;
    return s / ((x1 - x0) * (y1 - y0));
  };
  const stroke = (a: Vec2, b: Vec2) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * ppm));
    let hit = 0;
    for (let k = 0; k <= n; k++) {
      const x = Math.round(px(a.x + ((b.x - a.x) * k) / n, ox));
      const y = Math.round(px(a.y + ((b.y - a.y) * k) / n, oy));
      if (x >= 0 && y >= 0 && x < w && y < h && pen.data[y * w + x]) hit++;
    }
    return hit / (n + 1);
  };
  const wallGap = (b: Box, s: Side) => {
    const m = centre(b);
    let best = Infinity;
    for (const f of faces) {
      const vertical = s === "left" || s === "right";
      if ((f.axis === "v") !== vertical) continue;
      const t = vertical ? m.y : m.x;
      if (t < f.s - 0.05 || t > f.e + 0.05) continue;
      const d =
        s === "left"
          ? b.x0 - f.c
          : s === "right"
            ? f.c - b.x1
            : s === "top"
              ? b.y0 - f.c
              : f.c - b.y1;
      if (d > -0.15 && d < best) best = d;
    }
    return best;
  };
  // The open floor and everything as large as half the room is no part of a symbol.
  const parts = cells.filter((c) => c.area < 0.5 * roomArea && !(area(c) > 0.8 * area(bx)));
  const tangles = components(dilate(ink, 1), 0.01 * ppm * ppm).map((c) => ({
    x0: mx(c.box.x0),
    y0: my(c.box.y0),
    x1: mx(c.box.x1),
    y1: my(c.box.y1),
  }));
  if (kitchen)
    for (let i = 0; i < xs.length; i++)
      for (let j = i + 1; j < xs.length; j++) {
        const x0 = xs[i]!;
        const x1 = xs[j]!;
        if (x1 - x0 < 0.45 * ppm) continue;
        if (x1 - x0 > 0.82 * ppm) break;
        for (let a = 0; a < ys.length; a++)
          for (let b = a + 1; b < ys.length; b++) {
            const y0 = ys[a]!;
            const y1 = ys[b]!;
            const l = vSide(x0, y0, y1);
            const r0 = vSide(x1, y0, y1);
            if (l.wall === r0.wall || !(l.wall ? legV(x1, y0, y1) : legV(x0, y0, y1))) continue;
            const t = hSide(y0, x0, x1);
            const u = hSide(y1, x0, x1);
            if ((t.drawn || t.wall) && (u.drawn || u.wall)) legs.push(rectOf(x0, y0, x1, y1, 2));
          }
      }
  return {
    room,
    boards,
    rects,
    legs,
    tangles,
    dShapes,
    cells: parts,
    seats,
    ink: inkOf,
    stroke,
    wallGap,
  };
}

// ---------------------------------------------------------------------------
// Scoring rules
// ---------------------------------------------------------------------------

type Prior = Partial<Record<Room["type"], number>>;
/** How well a kind fits a room type; kinds not listed are impossible there. Unlabelled = "other". */
const PRIOR: Record<SymbolKind, Prior> = {
  bed_double: { bedroom: 0.2, other: 0.1, living: -0.15 },
  bed_single: { bedroom: 0.2, other: 0.1, living: -0.15 },
  nightstand: { bedroom: 0.2, other: 0 },
  wardrobe: { bedroom: 0.2, hall: 0.12, other: 0.05, storage: 0.2, living: -0.1 },
  sofa: { living: 0.2, other: 0, balcony: 0, kitchen: -0.2, bedroom: -0.1 },
  armchair: { living: 0.15, other: 0, balcony: 0.1, bedroom: 0 },
  coffee_table: { living: 0.2, other: 0, balcony: 0 },
  dining_table: { living: 0.15, kitchen: 0.2, other: 0.1, balcony: 0.1 },
  round_table: { living: 0.15, kitchen: 0.2, other: 0.05, balcony: 0.2 },
  chair: { living: 0, kitchen: 0, other: 0, balcony: 0.1, bedroom: 0 },
  rug: { living: 0.15, bedroom: 0.1, other: 0, hall: 0.05 },
  tv_unit: { living: 0.2, other: -0.05, bedroom: 0 },
  counter: { kitchen: 0.25, living: 0.05, other: 0 },
  sink: { kitchen: 0.2, living: 0.1, other: 0 },
  hob: { kitchen: 0.2, living: 0.15, other: 0.1 },
  fridge: { kitchen: 0.2, living: 0.1, other: 0 },
  toilet: { bathroom: 0.2, wc: 0.2, other: 0.1 },
  basin: { bathroom: 0.2, wc: 0.2, other: 0.05 },
  bathtub: { bathroom: 0.2, other: 0.05 },
  shower: { bathroom: 0.2, wc: 0.05, other: 0 },
  washer: { bathroom: 0.15, kitchen: 0.05, storage: 0.15, balcony: 0, other: 0, wc: 0.05 },
  desk: { bedroom: 0.15, other: 0.1, living: 0 },
  plant: { living: 0.1, balcony: 0.1, bedroom: 0.05, hall: 0.05, other: 0 },
};

const isEmptyBox = (sc: Scene, b: Box) => sc.ink(b) < 0.02;
const cellsIn = (sc: Scene, b: Box) =>
  sc.cells.filter((c) => inside(c, b) && area(c) < 0.97 * area(b));
/** Both diagonals of a box are drawn (shower tray, fridge). */
const crossed = (sc: Scene, b: Box) => {
  const a = { x: b.x0 + 0.06, y: b.y0 + 0.06 };
  const c = { x: b.x1 - 0.06, y: b.y1 - 0.06 };
  return sc.stroke(a, c) > 0.8 && sc.stroke({ x: c.x, y: a.y }, { x: a.x, y: c.y }) > 0.8;
};

/** One diagonal only: the CAD sign for a cabinet or a wardrobe. */
const slashed = (sc: Scene, b: Box) => {
  const e = 0.05;
  const diagonals: [Vec2, Vec2][] = [
    [
      { x: b.x0 + e, y: b.y0 + e / 2 },
      { x: b.x1 - e, y: b.y1 - e / 2 },
    ],
    [
      { x: b.x1 - e, y: b.y0 + e / 2 },
      { x: b.x0 + e, y: b.y1 - e / 2 },
    ],
  ];
  const [a, c] = diagonals.map(([p, q]) => sc.stroke(p, q)) as [number, number];
  return Math.max(a, c) > 0.8 && Math.min(a, c) < 0.5;
};

/** Side with its back to a wall; long sides first when `long` is set. */
function backSide(r: Rect, long: boolean): Side | null {
  const horizontal = W(r) >= H(r);
  const longSides: Side[] = horizontal ? ["top", "bottom"] : ["left", "right"];
  const shortSides: Side[] = horizontal ? ["left", "right"] : ["top", "bottom"];
  return (
    longSides.find((s) => r.contact[s]) ??
    (long ? null : (shortSides.find((s) => r.contact[s]) ?? null))
  );
}

function bedRules(sc: Scene, r: Rect): Hypothesis[] {
  const out: Hypothesis[] = [];
  const kids = cellsIn(sc, r);
  for (const head of SIDES) {
    const width = along(r, head);
    const length = across(r, head);
    if (!between(length, 1.75, 2.4) || !between(width, 0.75, 2.15) || length < width * 0.93)
      continue;
    const pillows = kids.filter(
      (c) =>
        between(along(c, head), 0.3, 1.0) &&
        between(across(c, head), 0.2, 0.68) &&
        along(c, head) > across(c, head) * 0.95 &&
        gapTo(c, r, head) < 0.34 &&
        c.fill > 0.72 &&
        !c.oval,
    );
    const double = width >= 1.3;
    const enough = double ? pillows.length >= 2 : pillows.length >= 1;
    if (!enough && !(r.contact[head] && kids.length)) continue;
    const score = 0.4 + (enough ? 0.35 : 0) + (r.contact[head] ? 0.1 : 0);
    out.push({ kind: double ? "bed_double" : "bed_single", box: r, front: OPPOSITE[head], score });
  }
  return out;
}

function sofaRules(sc: Scene, r: Rect): Hypothesis[] {
  const out: Hypothesis[] = [];
  const horizontal = W(r) >= H(r);
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  const seats = cellsIn(sc, r).filter(
    (c) => Math.min(W(c), H(c)) >= 0.36 && c.fill > 0.75 && !c.oval,
  );
  if (!seats.length) return out;
  const block = seats.reduce((b, c) => ({
    ...b,
    x0: Math.min(b.x0, c.x0),
    y0: Math.min(b.y0, c.y0),
    x1: Math.max(b.x1, c.x1),
    y1: Math.max(b.y1, c.y1),
  }));
  const share = seats.reduce((s, c) => s + area(c), 0) / area(r);
  if (!between(share, 0.35, 0.9)) return out;
  const chair = between(S, 0.6, 1.1) && L < 1.15 && seats.length === 1;
  if (!chair && !(between(S, 0.65, 1.2) && between(L, 1.3, 3.5))) return out;
  // An armchair has arms; a box with a strip along one side is a cabinet or a fridge.
  if (chair && SIDES.filter((s) => gapTo(block, r, s) > 0.05).length < 3) return out;
  const backs: Side[] = chair ? SIDES : horizontal ? ["top", "bottom"] : ["left", "right"];
  for (const back of backs) {
    const depth = gapTo(block, r, back);
    const front = gapTo(block, r, OPPOSITE[back]);
    if (depth < 0.08 || depth < front + 0.05) continue;
    out.push({
      kind: chair ? "armchair" : "sofa",
      box: r,
      front: OPPOSITE[back],
      score: 0.6 + (r.contact[back] ? 0.1 : 0) + (seats.length >= 2 ? 0.1 : 0),
    });
  }
  return out;
}

/** Things drawn around a table: seats, or the parts of them that stick out from under it. */
function chairsAround(sc: Scene, t: Box): Hypothesis[] {
  const chairs: Hypothesis[] = [];
  for (const side of SIDES) {
    const horizontal = side === "top" || side === "bottom";
    const groups: Box[] = [];
    for (const c of [...sc.cells, ...sc.seats]) {
      if (overlap(c, t) > 0.3 * area(c)) continue;
      const a0 = horizontal ? c.x0 : c.y0;
      const a1 = horizontal ? c.x1 : c.y1;
      const t0 = horizontal ? t.x0 : t.y0;
      const t1 = horizontal ? t.x1 : t.y1;
      const mid = (a0 + a1) / 2;
      const far =
        side === "top"
          ? t.y0 - c.y0
          : side === "bottom"
            ? c.y1 - t.y1
            : side === "left"
              ? t.x0 - c.x0
              : c.x1 - t.x1;
      const near =
        side === "top"
          ? t.y0 - c.y1
          : side === "bottom"
            ? c.y0 - t.y1
            : side === "left"
              ? t.x0 - c.x1
              : c.x0 - t.x1;
      if (mid < t0 - 0.1 || mid > t1 + 0.1 || near < -0.12 || far > 0.75 || far < 0.06) continue;
      if (!between(a1 - a0, 0.26, 0.72)) continue;
      const g = groups.find((b) => {
        const b0 = horizontal ? b.x0 : b.y0;
        const b1 = horizontal ? b.x1 : b.y1;
        return Math.min(a1, b1) - Math.max(a0, b0) > 0.6 * Math.min(a1 - a0, b1 - b0);
      });
      if (g) {
        g.x0 = Math.min(g.x0, c.x0);
        g.y0 = Math.min(g.y0, c.y0);
        g.x1 = Math.max(g.x1, c.x1);
        g.y1 = Math.max(g.y1, c.y1);
      } else groups.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 });
    }
    for (const g of groups) {
      const deep = horizontal ? H(g) : W(g);
      if (deep < 0.14 || deep > 0.75) continue;
      chairs.push({ kind: "chair", box: g, front: OPPOSITE[side], score: 0.6 });
    }
  }
  return chairs;
}

function tableRules(sc: Scene, r: Rect): Hypothesis[] {
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  const horizontal = W(r) >= H(r);
  const out: Hypothesis[] = [];
  const calm = sc.ink(r) < 0.06;
  if (!calm || !between(S, 0.4, 1.4) || L > 3.2) return out;
  const chairs = chairsAround(sc, r);
  const contacts = SIDES.filter((s) => r.contact[s]).length;
  if (S >= 0.55 && chairs.length >= 2 && contacts <= 1) {
    out.push({
      kind: "dining_table",
      box: r,
      front: horizontal ? "bottom" : "right",
      score: 0.55 + 0.06 * Math.min(4, chairs.length),
      parts: chairs,
    });
  }
  const longSides: Side[] = horizontal ? ["top", "bottom"] : ["left", "right"];
  if (chairs.length === 1 && contacts >= 1 && between(L, 0.8, 2.2) && between(S, 0.4, 0.95)) {
    // A desk: one chair pushed to a long side, the opposite side at the wall (or free).
    const chair = chairs[0]!;
    const at = longSides.find((s) => OPPOSITE[s] === chair.front);
    if (at) out.push({ kind: "desk", box: r, front: at, score: 0.7, parts: chairs });
  }
  if (!chairs.length && contacts === 0 && between(L, 0.45, 1.5) && S >= 0.38 && isEmptyBox(sc, r))
    out.push({ kind: "coffee_table", box: r, front: horizontal ? "bottom" : "right", score: 0.5 });
  return out;
}

function storageRules(sc: Scene, r: Rect): Hypothesis[] {
  const out: Hypothesis[] = [];
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  const horizontal = W(r) >= H(r);
  const back = backSide(r, true);
  const slash = between(S, 0.27, 0.8) && between(L, 0.8, 4.6) && slashed(sc, r);
  if (!back) {
    // Free-standing (a partition of a dressing area); which way it faces is settled later.
    if (slash)
      out.push({ kind: "wardrobe", box: r, front: horizontal ? "bottom" : "right", score: 0.6 });
    return out;
  }
  const front = OPPOSITE[back];
  if (slash) out.push({ kind: "wardrobe", box: r, front, score: 0.75 });
  // A line across a niche of a hall: built-in coat cupboard.
  if (sc.room.type === "hall" && r.drawn === 1 && between(S, 0.3, 0.7) && between(L, 0.8, 3.5))
    out.push({ kind: "wardrobe", box: r, front, score: 0.6 });
  const m = centre(r);
  const midline = horizontal
    ? sc.stroke({ x: r.x0 + 0.08, y: m.y }, { x: r.x1 - 0.08, y: m.y })
    : sc.stroke({ x: m.x, y: r.y0 + 0.08 }, { x: m.x, y: r.y1 - 0.08 });
  const dense = sc.ink(r);
  if (between(S, 0.42, 0.8) && between(L, 0.8, 4.6)) {
    // Hangers on a rail, or shelves: strokes all along the inside.
    const part = (from: number, to: number) =>
      sc.ink(
        horizontal
          ? { ...r, x0: r.x0 + from * L, x1: r.x0 + to * L }
          : { ...r, y0: r.y0 + from * L, y1: r.y0 + to * L },
      );
    const allAlong = [0, 1, 2].every((k) => part(k / 3, (k + 1) / 3) > 0.4 * dense);
    /** The rail runs on past an end: this is only a piece of the wardrobe. */
    const runsOn = (from: number, to: number) =>
      (horizontal
        ? sc.stroke({ x: from, y: m.y }, { x: to, y: m.y })
        : sc.stroke({ x: m.x, y: from }, { x: m.x, y: to })) > 0.8;
    const [e0, e1] = horizontal ? [r.x0, r.x1] : [r.y0, r.y1];
    const whole = !runsOn(e0 - 0.16, e0 - 0.06) && !runsOn(e1 + 0.06, e1 + 0.16);
    const hangers = dense > 0.07 && midline > 0.6 && allAlong && whole;
    const stray = sc.boards && r.drawn === 1 && !hangers;
    if (!stray)
      out.push({
        kind: "wardrobe",
        box: r,
        front,
        score: 0.4 + (hangers ? 0.35 : dense > 0.06 ? 0.12 : 0),
      });
  }
  if (between(S, 0.25, 0.62) && between(L, 1.0, 3.0)) {
    // A television: a narrow bar in front of the back edge.
    const set = cellsIn(sc, r).some((c) => {
      const len = horizontal ? W(c) : H(c);
      const deep = horizontal ? H(c) : W(c);
      return between(len, 0.6, 1.9) && deep < 0.2 && len < 0.92 * L;
    });
    out.push({ kind: "tv_unit", box: r, front, score: 0.38 + (set ? 0.35 : 0) });
  }
  return out;
}

function kitchenRules(sc: Scene, r: Rect): Hypothesis[] {
  const out: Hypothesis[] = [];
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  const kids = cellsIn(sc, r);
  const back = backSide(r, false);
  const nearest = SIDES.reduce((a, b) => (sc.wallGap(r, a) <= sc.wallGap(r, b) ? a : b));
  const front = OPPOSITE[back ?? nearest];
  const depthOk = Math.min(...SIDES.map((s) => sc.wallGap(r, s))) < 0.25;
  if (between(L, 0.4, 0.95) && between(S, 0.3, 0.68) && depthOk) {
    const rings = kids.filter(
      (c) => c.oval && between(W(c), 0.09, 0.34) && W(c) / H(c) < 1.25 && H(c) / W(c) < 1.25,
    );
    // Burners: count centres, a ring inside a ring is one burner.
    const spots: Vec2[] = [];
    for (const c of rings) {
      const p = centre(c);
      if (!spots.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.08)) spots.push(p);
    }
    if (spots.length >= 3) {
      // The outline of the hob itself, not of the worktop around it.
      const margin = Math.max(
        Math.min(...rings.map((c) => c.x0)) - r.x0,
        Math.min(...rings.map((c) => c.y0)) - r.y0,
        r.x1 - Math.max(...rings.map((c) => c.x1)),
        r.y1 - Math.max(...rings.map((c) => c.y1)),
      );
      out.push({ kind: "hob", box: r, front, score: 0.8 - Math.max(0, margin - 0.14) });
    }
    // Small plots: the burners run together into a dark square.
    else if (between(L, 0.45, 0.8) && between(S, 0.42, 0.68) && sc.ink(r, 0.02) > 0.35)
      out.push({ kind: "hob", box: r, front, score: 0.5 + 0.2 * Math.min(1, area(r) / 0.36) });
  }
  if (between(L, 0.4, 1.35) && between(S, 0.32, 0.66) && depthOk) {
    const bowls = kids.filter(
      (c) =>
        between(Math.min(W(c), H(c)), 0.24, 0.5) &&
        between(Math.max(W(c), H(c)), 0.26, 0.6) &&
        c.fill > 0.7,
    );
    const bowl = bowls[0];
    const drains = kids.filter(
      (c) => Math.min(W(c), H(c)) < 0.12 && Math.max(W(c), H(c)) > 0.15,
    ).length;
    if (bowl && area(bowl) < 0.75 * area(r))
      out.push({
        kind: "sink",
        box: r,
        front,
        score: 0.5 + (drains || bowls.length === 2 ? 0.2 : 0),
      });
  }
  // A fridge: its door is a strip along the front, nothing else is drawn inside.
  const strip = (c: Box, s: Side) =>
    across(c, s) < 0.13 && along(c, s) > 0.85 * along(r, s) && gapTo(c, r, s) < 0.04;
  const door = SIDES.find(
    (s) =>
      r.contact[OPPOSITE[s]] &&
      kids.some((c) => strip(c, s)) &&
      kids.every((c) => strip(c, s) || area(c) > 0.6 * area(r)) &&
      sc.ink(r, 0.14) < 0.03,
  );
  if (door && between(S, 0.5, 0.8) && L < 0.85 && L / S < 1.3)
    out.push({ kind: "fridge", box: r, front: door, score: 0.7 });
  // Lines from corner to corner run through burners as well.
  const burners = kids.filter((c) => c.oval).length >= 2;
  if (between(S, 0.48, 0.92) && L < 1.0 && L / S < 1.3 && back && !burners && crossed(sc, r))
    out.push({ kind: "fridge", box: r, front, score: 0.7 });
  else if (
    sc.room.type === "kitchen" &&
    between(S, 0.55, 0.92) &&
    L / S < 1.25 &&
    back &&
    r.drawn >= 3 &&
    sc.ink(r) < 0.03
  )
    out.push({ kind: "fridge", box: r, front, score: 0.5 });
  return out;
}

function bathRules(sc: Scene, r: Rect): Hypothesis[] {
  const out: Hypothesis[] = [];
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  const horizontal = W(r) >= H(r);
  const kids = cellsIn(sc, r);
  const longBack = backSide(r, true);
  const back = backSide(r, false);
  if (between(L, 1.3, 2.05) && between(S, 0.62, 1.0) && back) {
    const tub = kids.some((c) => area(c) > 0.55 * area(r) && c.fill > 0.7);
    if (tub)
      out.push({
        kind: "bathtub",
        box: r,
        front: OPPOSITE[longBack ?? (horizontal ? "top" : "left")],
        score: 0.7,
      });
  }
  if (between(S, 0.62, 1.3) && L < 1.65 && L / S < 1.7) {
    const corners = SIDES.filter((s) => r.contact[s]).length;
    const drain = kids.some((c) => c.oval && W(c) < 0.24);
    const cross = crossed(sc, r);
    const wet = sc.room.type === "bathroom" || sc.room.type === "wc";
    if (corners >= 2 && wet && !cross && !drain && S >= 0.68 && sc.ink(r) > 0.03)
      // A tray with a shower head and its spray, whatever they look like.
      out.push({ kind: "shower", box: r, front: OPPOSITE[back ?? "top"], score: 0.42 });
    if (corners >= 2 && (cross || drain))
      out.push({
        kind: "shower",
        box: r,
        front: OPPOSITE[back ?? "top"],
        score: 0.55 + (cross ? 0.2 : 0.05),
      });
  }
  if (between(L, 0.32, 1.45) && between(S, 0.25, 0.7) && back) {
    const bowl = kids.find(
      (c) => c.oval && between(Math.min(W(c), H(c)), 0.2, 0.5) && Math.max(W(c), H(c)) < 0.68,
    );
    const tap = kids.some((c) => Math.max(W(c), H(c)) < 0.09);
    const b = longBack ?? back;
    // The bowl of a toilet is as wide as the whole symbol; a basin has a rim around its bowl.
    const rim = bowl
      ? Math.min(...SIDES.filter((q) => q !== b && q !== OPPOSITE[b]).map((q) => gapTo(bowl, r, q)))
      : 0;
    if (bowl && L < 1.45 && rim > 0.025) {
      out.push({ kind: "basin", box: r, front: OPPOSITE[b], score: 0.6 + (tap ? 0.12 : 0) });
    }
  }
  if (between(L, 0.48, 0.78) && between(S, 0.45, 0.72) && back) {
    const drum = kids.find(
      (c) => c.oval && between(W(c), 0.28, 0.52) && Math.abs(W(c) - H(c)) < 0.06,
    );
    if (drum) {
      // The control strip is at the front or the back; the wall decides.
      out.push({ kind: "washer", box: r, front: OPPOSITE[back], score: 0.74 });
    } else if (
      sc.room.type === "bathroom" &&
      L / S < 1.25 &&
      SIDES.filter((s) => r.contact[s]).length >= 2 &&
      !kids.some((c) => area(c) > 0.05 && area(c) < 0.65 * area(r))
    )
      out.push({ kind: "washer", box: r, front: OPPOSITE[back], score: 0.46 });
  }
  return out;
}

function bedsideRules(sc: Scene, r: Rect): Hypothesis[] {
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  if (!between(S, 0.28, 0.65) || L > 0.7 || L / S > 1.6) return [];
  const back = backSide(r, false);
  if (!back) return [];
  const lamp = lampIn(sc, r);
  if (!lamp && !isEmptyBox(sc, r)) return [];
  return [{ kind: "nightstand", box: r, front: OPPOSITE[back], score: 0.42 + (lamp ? 0.15 : 0) }];
}

function rugRules(sc: Scene, r: Rect): Hypothesis[] {
  const L = Math.max(W(r), H(r));
  const S = Math.min(W(r), H(r));
  if (!between(L, 1.4, 4.4) || !between(S, 0.9, 3.4) || SIDES.some((s) => r.contact[s])) return [];
  const border = sc.rects.some((k) => {
    if (k === r || !inside(k, r)) return false;
    const gaps = SIDES.map((s) => gapTo(k, r, s));
    return (
      Math.min(...gaps) > -0.03 &&
      Math.max(...gaps) < 0.24 &&
      gaps.filter((g) => g > 0.03).length >= 3
    );
  });
  if (!border) return [];
  return [{ kind: "rug", box: r, front: W(r) >= H(r) ? "bottom" : "right", score: 0.55 }];
}

function ovalRules(sc: Scene): Hypothesis[] {
  const out: Hypothesis[] = [];
  for (const c of sc.cells) {
    if (!c.oval) continue;
    const L = Math.max(W(c), H(c));
    const S = Math.min(W(c), H(c));
    // Toilet bowl: a 35 × 50 cm oval, its long axis pointing away from a wall or a tank.
    if (between(S, 0.26, 0.48) && between(L, 0.36, 0.68) && L / S > 1.12) {
      const ends: Side[] = W(c) > H(c) ? ["left", "right"] : ["top", "bottom"];
      const back = ends.find((s) => sc.wallGap(c, s) < 0.42 && sc.wallGap(c, OPPOSITE[s]) > 0.3);
      if (back) {
        const gap = Math.max(0, sc.wallGap(c, back));
        const box = { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 };
        if (back === "left") box.x0 -= gap;
        else if (back === "right") box.x1 += gap;
        else if (back === "top") box.y0 -= gap;
        else box.y1 += gap;
        // A basin's bowl lies in its own outline: something larger drawn around it.
        const framed = sc.rects.some(
          (r) => inside(c, r) && area(r) < 1.2 && gapTo(c, r, OPPOSITE[back]) > 0.03,
        );
        const tank = sc.cells.some(
          (k) =>
            k !== c &&
            overlap(k, box) > 0.6 * area(k) &&
            gapTo(k, box, back) < 0.1 &&
            across(k, back) < 0.28,
        );
        if (!framed)
          out.push({ kind: "toilet", box, front: OPPOSITE[back], score: 0.6 + (tank ? 0.2 : 0) });
      }
    }
    if (L / S < (sc.room.type === "living" ? 2.3 : 1.6) && between(S, 0.4, 1.8)) {
      const chairs = chairsAround(sc, c);
      const free = SIDES.every((s) => sc.wallGap(c, s) > 0.08);
      if (chairs.length >= 2)
        out.push({
          kind: "round_table",
          box: c,
          front: "bottom",
          score: 0.6 + 0.05 * Math.min(4, chairs.length),
          parts: chairs,
        });
      else if (free && L <= 1.35)
        out.push({ kind: "coffee_table", box: c, front: "bottom", score: 0.55 });
    }
  }
  return out;
}

/** Toilets and basins drawn as a D with the flat side at the wall. */
function dShapeRules(sc: Scene): Hypothesis[] {
  return sc.dShapes.flatMap((c): Hypothesis[] => {
    const gap = sc.wallGap(c, c.back);
    if (gap > 0.32) return [];
    const box: Box = { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 };
    if (gap > 0) {
      if (c.back === "left") box.x0 -= gap;
      else if (c.back === "right") box.x1 += gap;
      else if (c.back === "top") box.y0 -= gap;
      else box.y1 += gap;
    }
    const front = OPPOSITE[c.back];
    return c.dot
      ? [{ kind: "basin", box, front, score: 0.66 }]
      : [{ kind: "toilet", box, front, score: 0.62 }];
  });
}

/**
 * Last resort for a WC or bathroom without a toilet: the dense drawing of its size at a wall is
 * the bowl, hidden under hatching and labels.
 */
function toiletFallback(sc: Scene, chosen: readonly Hypothesis[]): Hypothesis | null {
  if (sc.room.type !== "wc" && sc.room.type !== "bathroom") return null;
  if (chosen.some((h) => h.kind === "toilet")) return null;
  for (const b of sc.tangles) {
    const L = Math.max(W(b), H(b));
    const S = Math.min(W(b), H(b));
    if (!between(L, 0.45, 0.8) || !between(S, 0.32, 0.6) || sc.ink(b, 0) < 0.2) continue;
    if (chosen.some((h) => overlap(h.box, b) > 0.1 * area(b))) continue;
    const back = SIDES.reduce((p, q) => (sc.wallGap(b, p) <= sc.wallGap(b, q) ? p : q));
    if (sc.wallGap(b, back) > 0.35) continue;
    return { kind: "toilet", box: b, front: OPPOSITE[back], score: 0.55 };
  }
  return null;
}

/** A bathroom without a tub or tray: unexplained lines filling a corner are its shower. */
function showerFallback(sc: Scene, chosen: readonly Hypothesis[]): Hypothesis | null {
  if (sc.room.type !== "bathroom") return null;
  if (chosen.some((h) => h.kind === "shower" || h.kind === "bathtub")) return null;
  const groups: Box[] = [];
  for (const t of sc.tangles) {
    if (chosen.some((h) => overlap(h.box, t) > 0.2 * area(t))) continue;
    let box: Box = { x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1 };
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i]!;
      if (overlap({ x0: g.x0 - 0.12, y0: g.y0 - 0.12, x1: g.x1 + 0.12, y1: g.y1 + 0.12 }, box)) {
        box = {
          x0: Math.min(g.x0, box.x0),
          y0: Math.min(g.y0, box.y0),
          x1: Math.max(g.x1, box.x1),
          y1: Math.max(g.y1, box.y1),
        };
        groups.splice(i, 1);
      }
    }
    groups.push(box);
  }
  for (const g of groups) {
    const near = SIDES.filter((s) => sc.wallGap(g, s) < 0.25);
    if (!between(Math.min(W(g), H(g)), 0.5, 1.1) || !between(Math.max(W(g), H(g)), 0.7, 1.6))
      continue;
    if (near.length < 2) continue;
    return { kind: "shower", box: g, front: OPPOSITE[near[0]!], score: 0.55 };
  }
  return null;
}

/** Ink all along the ellipse of a box: a circle, whatever is drawn inside it. */
const ringed = (sc: Scene, b: Box) => {
  const m = centre(b);
  const N = 32;
  let hit = 0;
  for (let k = 0; k < N; k++) {
    const at = (t: number): Vec2 => ({
      x: m.x + (W(b) / 2) * Math.cos(t),
      y: m.y + (H(b) / 2) * Math.sin(t),
    });
    const t = ((k + 0.5) / N) * 2 * Math.PI;
    if (sc.stroke(at(t - 0.05), at(t + 0.05)) > 0.5) hit++;
  }
  return hit >= 0.85 * N;
};

/** A small circle in the middle of a box of bedside size, plain or crossed: its lamp. */
const lampIn = (sc: Scene, r: Box) => {
  const m = centre(r);
  for (let d = 0.1; d <= Math.min(0.36, 0.8 * Math.min(W(r), H(r))); d += 0.03)
    for (const dx of [0, -0.04, 0.04])
      for (const dy of [0, -0.04, 0.04]) {
        const [x, y] = [m.x + dx, m.y + dy];
        if (ringed(sc, { x0: x - d / 2, y0: y - d / 2, x1: x + d / 2, y1: y + d / 2 })) return true;
      }
  return false;
};

/** Leafy stars: a small dense tangle of lines that is neither a box nor an oval. */
function plantRules(sc: Scene): Hypothesis[] {
  const out: Hypothesis[] = [];
  for (const b of sc.tangles) {
    const L = Math.max(W(b), H(b));
    const S = Math.min(W(b), H(b));
    if (!between(L, 0.28, 0.95) || L / S > 1.3) continue;
    if (!pointInPolygon(centre(b), sc.room.polygon)) continue;
    // The lamp of a bedside table is a star in a box.
    if (sc.rects.some((r) => Math.max(W(r), H(r)) < 0.75 && inside(b, r) && lampIn(sc, r)))
      continue;
    // Small leaves: several small cells around the middle, dense lines, empty corners.
    const leaves = sc.cells.filter((k) => inside(k, b) && Math.max(W(k), H(k)) < 0.45 * L);
    const m = centre(b);
    const q = 0.18 * L;
    const cornerInk = [
      { x0: b.x0, y0: b.y0, x1: b.x0 + q, y1: b.y0 + q },
      { x0: b.x1 - q, y0: b.y0, x1: b.x1, y1: b.y0 + q },
      { x0: b.x0, y0: b.y1 - q, x1: b.x0 + q, y1: b.y1 },
      { x0: b.x1 - q, y0: b.y1 - q, x1: b.x1, y1: b.y1 },
    ].reduce((s, k) => s + sc.ink(k, 0), 0);
    const c = 0.25 * L;
    const core = sc.ink({ x0: m.x - c, y0: m.y - c, x1: m.x + c, y1: m.y + c }, 0);
    // Leaves drawn as spokes in a pot: lines that meet in the middle of a circle.
    const hub = sc.ink({ x0: m.x - q / 2, y0: m.y - q / 2, x1: m.x + q / 2, y1: m.y + q / 2 }, 0);
    if (L < 0.8 && hub > 0.6 && core > 0.14 && core < hub && ringed(sc, b))
      out.push({ kind: "plant", box: b, front: "bottom", score: 0.7 });
    else if (leaves.length >= 4 && cornerInk < 0.25 && core > 0.18)
      out.push({ kind: "plant", box: b, front: "bottom", score: 0.6 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

const MIN_SCORE = 0.55;
/** Larger outlines explain more of the drawing: a little bonus breaks ties with their parts. */
const sizeBonus = (b: Box) => 0.12 * Math.min(1, area(b) / 2);

/** Runs of counter: the drawn outline(s) that hold the sink or the hob, or line a kitchen wall. */
function counterRules(sc: Scene, modules: Hypothesis[]): Hypothesis[] {
  const out: Hypothesis[] = [];
  for (const r of [...sc.rects, ...sc.legs]) {
    const back = backSide(r, true);
    if (!back) continue;
    const L = along(r, back);
    const S = across(r, back);
    if (!between(S, 0.45, 0.82) || L < 0.85 || L < S * 1.15) continue;
    // The best outline of each: an inner rectangle with lines of its own, clear of the counter's.
    const pick = (kind: SymbolKind, not?: Hypothesis) =>
      modules
        .filter((m) => !not || overlap(m.box, not.box) < 0.1 * area(m.box))
        .filter((m) => m.kind === kind && inside(m.box, r, 0.06) && area(m.box) < 0.6 * area(r))
        .map((m) => ({
          m,
          v:
            m.score +
            0.05 * (m.box.drawn ?? 0) +
            0.2 * Math.min(1, area(m.box)) +
            (across(m.box, back) < S - 0.05 ? 0.15 : 0),
        }))
        .sort((a, b) => b.v - a.v)[0]?.m;
    const sink = pick("sink");
    const hob = pick("hob", sink);
    const held = [sink, hob].filter((m) => m !== undefined);
    if (!held.length && sc.room.type !== "kitchen") continue;
    if (!held.length && sc.ink(r) > 0.05) continue;
    out.push({
      kind: "counter",
      box: r,
      front: OPPOSITE[back],
      // A run that swallows the fridge beside it is one outline too long.
      score:
        0.45 +
        0.2 * held.length -
        Math.max(
          0,
          ...modules
            .filter((m) => m.kind === "fridge" && overlap(m.box, r) > 0.7 * area(m.box))
            .map((m) => (m.score >= 0.7 ? 0.3 : 0.15)),
        ),
      parts: held.map((m) => ({ ...m, front: OPPOSITE[back] })),
    });
  }
  return out;
}

/** The second leg of an L-shaped counter ends where the first one stands in the corner. */
function cornerCut(h: Hypothesis, chosen: readonly Hypothesis[]): Hypothesis | null {
  let box: Hypothesis["box"] = h.box;
  const horizontal = h.front === "top" || h.front === "bottom";
  for (const c of chosen) {
    if (c.kind !== "counter" || overlap(c.box, box) === 0) continue;
    if ((c.front === "top" || c.front === "bottom") === horizontal) continue;
    const i = inter(c.box, box);
    if (horizontal)
      box = i.x0 - box.x0 < box.x1 - i.x1 ? { ...box, x0: i.x1 } : { ...box, x1: i.x0 };
    else box = i.y0 - box.y0 < box.y1 - i.y1 ? { ...box, y0: i.y1 } : { ...box, y1: i.y0 };
  }
  if (box === h.box) return h;
  if ((horizontal ? W(box) : H(box)) < 0.45) return null;
  return { ...h, box, parts: h.parts?.filter((p) => inside(p.box, box, 0.06)) };
}

function recogniseRoom(sc: Scene): Hypothesis[] {
  const all: Hypothesis[] = [...ovalRules(sc), ...dShapeRules(sc), ...plantRules(sc)];
  const modules: Hypothesis[] = [];
  for (const r of sc.rects) {
    all.push(...bedRules(sc, r), ...sofaRules(sc, r), ...tableRules(sc, r));
    all.push(
      ...storageRules(sc, r),
      ...bathRules(sc, r),
      ...bedsideRules(sc, r),
      ...rugRules(sc, r),
    );
    modules.push(...kitchenRules(sc, r));
  }
  all.push(...counterRules(sc, modules), ...modules.filter((m) => m.kind === "fridge"));

  const scored = all
    .flatMap((h) => {
      const prior = PRIOR[h.kind][sc.room.type];
      if (prior === undefined) return [];
      // Outlines with lines of their own are more certain than ones closed by the wall.
      const lines = 0.04 * (Math.max(2, h.box.drawn ?? 3) - 3) + 0.3 * ((h.box.cover ?? 1) - 1);
      return [{ ...h, score: h.score + prior + lines }];
    })
    .filter((h) => h.score >= MIN_SCORE)
    .sort((a, b) => b.score + sizeBonus(b.box) - (a.score + sizeBonus(a.box)));

  const chosen: Hypothesis[] = [];
  const solid = (h: Hypothesis) => h.kind !== "rug";
  const clash = (a: Hypothesis, b: Hypothesis) => {
    if (solid(a) !== solid(b)) return false;
    const o = overlap(a.box, b.box);
    return o > 0.2 * Math.min(area(a.box), area(b.box));
  };
  // Rugs last: they lie under other items, and one that cuts a sofa in half is the wrong outline.
  const cut = (h: Hypothesis) =>
    chosen.reduce((sum, c) => {
      const share = overlap(c.box, h.box) / Math.max(1e-6, area(c.box));
      return sum + (share > 0.9 ? 0 : share);
    }, 0);
  const solids = scored.filter(solid);
  const rugs = () =>
    scored
      .filter((h) => !solid(h))
      .map((h) => ({ ...h, score: h.score - 0.2 * cut(h) }))
      .sort((a, b) => b.score + sizeBonus(b.box) - (a.score + sizeBonus(a.box)));
  const consider = (h0: Hypothesis) => {
    const h = h0.kind === "counter" ? cornerCut(h0, chosen) : h0;
    if (!h) return;
    if (
      chosen.some(
        (c) => clash(c, h) || (c.parts ?? []).some((p) => p.kind === "chair" && clash(p, h)),
      )
    )
      return;
    // Chairs that another item already explains are not this table's.
    const parts = h.parts?.filter((p) => p.kind !== "chair" || !chosen.some((c) => clash(c, p)));
    if (h.kind === "dining_table" || h.kind === "round_table") if ((parts?.length ?? 0) < 2) return;
    chosen.push({ ...h, parts });
  };
  solids.forEach(consider);
  rugs().forEach(consider);
  const bowl = toiletFallback(sc, chosen);
  if (bowl) chosen.push(bowl);
  const tray = showerFallback(sc, chosen);
  if (tray) chosen.push(tray);
  // A free-standing wardrobe faces the other cabinets of its dressing area.
  const robes = chosen.filter((h) => h.kind === "wardrobe");
  for (const h of robes) {
    if (SIDES.some((s) => sc.wallGap(h.box, s) < 0.15 && OPPOSITE[s] === h.front)) continue;
    const others = robes.filter((r) => r !== h).map((r) => centre(r.box));
    if (!others.length) continue;
    const m = centre(h.box);
    const v = others.reduce((s, c) => ({ x: s.x + c.x - m.x, y: s.y + c.y - m.y }), { x: 0, y: 0 });
    h.front = W(h.box) >= H(h.box) ? (v.y >= 0 ? "bottom" : "top") : v.x >= 0 ? "right" : "left";
  }
  // A fridge in a corner touches two walls: it faces the way the counter beside it does.
  for (const h of chosen) {
    if (h.kind !== "fridge") continue;
    const distance = (c: Box) => {
      const i = inter(c, h.box);
      return Math.max(0, i.x0 - i.x1) + Math.max(0, i.y0 - i.y1);
    };
    const run = chosen
      .filter((c) => c.kind === "counter" && sc.wallGap(h.box, OPPOSITE[c.front]) < 0.2)
      .sort((a, b) => distance(a.box) - distance(b.box))[0];
    if (run) h.front = run.front;
  }
  // A bedside table stands beside a bed; elsewhere a small box is something else.
  const beds = chosen.filter((h) => h.kind === "bed_double" || h.kind === "bed_single");
  return chosen.filter((h) => {
    if (h.kind !== "nightstand") return true;
    return beds.some((b) => {
      const g = {
        x0: b.box.x0 - 0.35,
        y0: b.box.y0 - 0.35,
        x1: b.box.x1 + 0.35,
        y1: b.box.y1 + 0.35,
      };
      return overlap(h.box, g) > 0;
    });
  });
}

/** What a room is, judged by the furniture drawn in it; null when that says nothing. */
export function roomTypeFromItems(items: readonly Pick<DrawnItem, "kind">[]): Room["type"] | null {
  const has = (...kinds: SymbolKind[]) => items.some((i) => kinds.includes(i.kind));
  if (has("bed_double", "bed_single")) return "bedroom";
  if (has("bathtub", "shower")) return "bathroom";
  if (has("toilet")) return "wc";
  if (has("sofa")) return "living";
  if (has("sink", "hob")) return "kitchen";
  if (has("washer") && !has("counter")) return "bathroom";
  if (has("basin")) return "wc";
  return null;
}

/**
 * Symbols of every room, in plan metres. A room without a known type is searched with every
 * kind of furniture allowed; what is found tells the type, and the search is repeated with it.
 */
export function recogniseSymbols(input: SymbolInput): {
  items: DrawnItem[];
  /** Types of the rooms that had none. */
  roomTypes: Map<string, Room["type"]>;
} {
  const mask = furnitureLines(input);
  const items: DrawnItem[] = [];
  const roomTypes = new Map<string, Room["type"]>();
  for (const room of input.floor.rooms) {
    if (room.polygon.length < 3) continue;
    const scene = buildScene(room, input, mask);
    const search = (type: Room["type"]) => {
      const found: DrawnItem[] = [];
      const emit = (h: Hypothesis) => {
        const c = centre(h.box);
        const horizontal = h.front === "left" || h.front === "right";
        found.push({
          kind: h.kind,
          x: c.x,
          y: c.y,
          front: OUT[h.front],
          w: horizontal ? H(h.box) : W(h.box),
          d: horizontal ? W(h.box) : H(h.box),
          score: Math.min(1, h.score),
          roomId: room.id,
        });
        for (const p of h.parts ?? []) emit(p);
      };
      const typed = { ...scene, room: { ...room, type } };
      for (const h of recogniseRoom(typed)) emit(h);
      return found;
    };
    let found = search(room.type);
    if (room.type === "other" && /^Oda \d+$/.test(room.name)) {
      const type = roomTypeFromItems(found);
      if (type) {
        roomTypes.set(room.id, type);
        found = search(type);
      }
    }
    items.push(...found);
  }
  return { items, roomTypes };
}
