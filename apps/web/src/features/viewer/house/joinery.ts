import {
  add,
  distance,
  ensureCCW,
  normalize,
  perp,
  pointInPolygon,
  scale,
  sub,
  type Floor,
  type Opening,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";
import { Color, Float32BufferAttribute, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { joinTags, MeshBuffer, setVertexTags, toGeometry } from "./buildGeometry";

/*
 * Doors, windows, sliding doors and balcony railings as simple solids, merged into one geometry
 * per material for the whole floor (three draw calls however many openings there are).
 */

/** "groove" is the shadow line around the panels of white doors. */
export type JoineryMaterial = "white" | "dark" | "groove" | "glass";
type Buffers = Record<JoineryMaterial, MeshBuffer>;

/** Local frame of an opening or leaf: s along `dir`, l along `normal`, y up. */
interface Frame {
  o: Vec2;
  dir: Vec2;
  normal: Vec2;
}

type Range = readonly [number, number];

function box(b: MeshBuffer, f: Frame, s: Range, l: Range, y: Range) {
  const at = (u: number, v: number) => add(f.o, add(scale(f.dir, u), scale(f.normal, v)));
  const poly = ensureCCW([at(s[0], l[0]), at(s[1], l[0]), at(s[1], l[1]), at(s[0], l[1])]);
  b.pushPrism(poly, y[0], y[1], y[0] > 1e-6);
}

export const LINING = 0.035;
/** A drawn sliding door is pushed open by this share of its leaf. */
export const SLIDE_SHARE = 0.68;
/** Width of the leaf that opens; wide balcony doors have fixed glass beside it. */
export const balconyLeafWidth = (o: { type: string; width: number }, clear: number) =>
  o.type === "balcony_door" && o.width > 1.25 ? Math.min(0.9, o.width * 0.5) : 2 * clear;
const CASING_WIDTH = 0.06;
const CASING_DEPTH = 0.018;
/** Doors stand open as drawn on the plan, a little short of the wall. */
export const OPEN_ANGLE = (82 * Math.PI) / 180;

/** How a leaf moves: about its hinge, or along the wall. The geometry is built fully open. */
export type LeafMotion =
  /** `sign`: plan rotation (x towards y) that opens the leaf, seen from the hinge. */
  | { kind: "swing"; hinge: Vec2; sign: 1 | -1 }
  /** Travel of the leaf from open to closed. */
  | { kind: "slide"; travel: Vec2 };

/** A part of the joinery that moves on its own; vertices carry its index (see VertexTags). */
export interface JoineryPiece {
  wallId: string;
  /** The opening it belongs to; undefined for railings. */
  openingId?: string;
  /** Centre of the opening or railing (plan x, height, plan y). */
  center: { x: number; y: number; z: number };
  leaf?: LeafMotion;
}

/** Rectangular frame in the plane of `f`: two jambs, a head and (optionally) a bottom rail. */
function frameOf(
  b: MeshBuffer,
  f: Frame,
  s: Range,
  l: Range,
  y: Range,
  width: number,
  bottom: boolean,
) {
  box(b, f, [s[0], s[0] + width], l, y);
  box(b, f, [s[1] - width, s[1]], l, y);
  box(b, f, [s[0] + width, s[1] - width], l, [y[1] - width, y[1]]);
  if (bottom) box(b, f, [s[0] + width, s[1] - width], l, [y[0], y[0] + width]);
}

/** Lining of the opening and the casing around it on both wall faces. */
function lining(b: MeshBuffer, f: Frame, w: number, h: number, t: number) {
  const half = t / 2;
  frameOf(b, f, [-w / 2, w / 2], [-half - 0.004, half + 0.004], [0, h], LINING, false);
  for (const side of [1, -1]) {
    const l: Range = side > 0 ? [half, half + CASING_DEPTH] : [-half - CASING_DEPTH, -half];
    const reveal = 0.012;
    box(b, f, [-w / 2 - CASING_WIDTH, -w / 2 + reveal], l, [0, h + CASING_WIDTH]);
    box(b, f, [w / 2 - reveal, w / 2 + CASING_WIDTH], l, [0, h + CASING_WIDTH]);
    box(b, f, [-w / 2 + reveal, w / 2 - reveal], l, [h - reveal, h + CASING_WIDTH]);
  }
}

/**
 * Frame of a leaf hinged at one end of the opening, turned open towards `side`. Its s axis runs
 * from the hinge along the leaf; l = 0 is the face that touches the wall face when closed.
 */
function leafFrame(f: Frame, hinge: number, towards: 1 | -1, side: 1 | -1, t: number): Frame {
  const free = scale(f.dir, towards);
  const out = scale(f.normal, side);
  const c = Math.cos(OPEN_ANGLE);
  const s = Math.sin(OPEN_ANGLE);
  return {
    o: add(add(f.o, scale(f.dir, hinge)), scale(out, t / 2)),
    dir: add(scale(free, c), scale(out, s)),
    // Points back over the wall opening's free side.
    normal: add(scale(free, s), scale(out, -c)),
  };
}

function handle(b: MeshBuffer, f: Frame, s: number, l0: number, l1: number, y = 1.02) {
  for (const [face, sign] of [
    [l0, -1],
    [l1, 1],
  ] as const) {
    const out = (a: number, c: number): Range =>
      sign > 0 ? [face + a, face + c] : [face - c, face - a];
    box(b, f, [s - 0.025, s + 0.025], out(0, 0.008), [y - 0.09, y + 0.09]);
    box(b, f, [s - 0.012, s + 0.012], out(0.008, 0.05), [y - 0.012, y + 0.012]);
    box(b, f, [s - 0.11, s + 0.012], out(0.035, 0.055), [y - 0.011, y + 0.011]);
  }
}

/** Swing of a leaf built by `leafFrame` with the same arguments. */
function swingOf(f: Frame, leaf: Frame, towards: 1 | -1, side: 1 | -1): LeafMotion {
  const free = scale(f.dir, towards);
  const out = scale(f.normal, side);
  return { kind: "swing", hinge: leaf.o, sign: free.x * out.y - free.y * out.x > 0 ? 1 : -1 };
}

/** Starts a moving part: what is pushed next belongs to it. */
type StartLeaf = (motion: LeafMotion) => void;

function door(
  b: Buffers,
  f: Frame,
  o: Opening,
  wall: Wall,
  entrance: boolean,
  startLeaf: StartLeaf,
) {
  const t = wall.thickness;
  lining(b.white, f, o.width, o.height, t);
  const side = o.swingSide === "back" ? -1 : 1;
  const atStart = o.swing !== "right";
  const clear = o.width / 2 - LINING;
  const leaf = leafFrame(f, atStart ? -clear : clear, atStart ? 1 : -1, side, t);
  startLeaf(swingOf(f, leaf, atStart ? 1 : -1, side));
  const w = 2 * clear - 0.004;
  const y: Range = [0.008, o.height - LINING - 0.004];
  const l: Range = [0.004, 0.044];
  const mat = entrance ? b.dark : b.white;
  box(mat, leaf, [0, w], l, y);
  // Raised panels on both faces catch the light like a real door leaf.
  const m = 0.11;
  if (w > 0.5) {
    for (const [p0, p1] of [
      [y[0] + 0.14, 0.92],
      [1.12, y[1] - m],
    ] as const) {
      box(mat, leaf, [m, w - m], [l[0] - 0.005, l[0]], [p0, p1]);
      box(mat, leaf, [m, w - m], [l[1], l[1] + 0.005], [p0, p1]);
      if (entrance) continue;
      // Without a shadow line a closed white door disappears in a white wall.
      const g = 0.012;
      for (const face of [
        [l[0] - 0.0015, l[0]],
        [l[1], l[1] + 0.0015],
      ] as const)
        frameOf(b.groove, leaf, [m - g, w - m + g], face, [p0 - g, p1 + g], g, true);
    }
  }
  handle(entrance ? b.white : b.dark, leaf, w - 0.055, l[0], l[1]);
}

function glazing(b: Buffers, f: Frame, s: Range, l: number, y: Range) {
  box(b.glass, f, s, [l - 0.006, l + 0.006], y);
}

/** Glazed panel: a frame and its pane. */
function panel(b: Buffers, mat: JoineryMaterial, f: Frame, s: Range, l: Range, y: Range, w = 0.05) {
  frameOf(b[mat], f, s, l, y, w, true);
  glazing(b, f, [s[0] + w, s[1] - w], (l[0] + l[1]) / 2, [y[0] + w, y[1] - w]);
}

function window_(b: Buffers, f: Frame, o: Opening, wall: Wall) {
  const half = o.width / 2;
  const board = o.sill > 0.05 ? 0.025 : 0;
  const y: Range = [o.sill + board, o.sill + o.height];
  if (board) {
    // Sill board, projecting on both faces.
    const l = wall.thickness / 2 + 0.03;
    box(b.white, f, [-half - 0.03, half + 0.03], [-l, l], [o.sill - 0.005, o.sill + board]);
  }
  const depth = Math.min(0.08, wall.thickness * 0.7);
  const l: Range = [-depth / 2, depth / 2];
  frameOf(b.white, f, [-half, half], l, y, 0.045, true);
  const sashes = Math.max(1, Math.round(o.width / 0.85));
  const inner = o.width - 0.09;
  for (let i = 0; i < sashes; i++) {
    const s0 = -half + 0.045 + (inner * i) / sashes;
    const s1 = -half + 0.045 + (inner * (i + 1)) / sashes;
    panel(b, "white", f, [s0, s1], [l[0] + 0.012, l[1] - 0.006], [y[0] + 0.045, y[1] - 0.045]);
    if (sashes > 1 && i % 2 === 0) {
      box(
        b.dark,
        f,
        [s1 - 0.032, s1 - 0.018],
        [l[1] - 0.006, l[1] + 0.03],
        [y[0] + (y[1] - y[0]) * 0.42, y[0] + (y[1] - y[0]) * 0.42 + 0.12],
      );
    }
  }
}

/** Dark-framed sliding door: one fixed panel, the other pushed open over it. */
function slidingDoor(b: Buffers, f: Frame, o: Opening, wall: Wall, startLeaf: StartLeaf) {
  const half = o.width / 2;
  const depth = Math.min(0.12, wall.thickness);
  frameOf(b.dark, f, [-half, half], [-depth / 2, depth / 2], [0, o.height], 0.045, false);
  box(b.dark, f, [-half, half], [-depth / 2, depth / 2], [0, 0.018]);
  const inner = half - 0.045;
  const y: Range = [0.018, o.height - 0.045];
  panel(b, "dark", f, [-inner, 0.025], [-0.045, -0.008], y);
  // Pushed two thirds open: the way to the balcony is free.
  const slide = inner * SLIDE_SHARE;
  startLeaf({ kind: "slide", travel: scale(f.dir, slide) });
  const s: Range = [-0.025 - slide, inner - slide];
  panel(b, "dark", f, s, [0.008, 0.045], y);
  box(b.white, f, [s[1] - 0.035, s[1] - 0.015], [0.045, 0.07], [0.95, 1.2]);
}

/** Glazed balcony door: an open leaf at the hinge end, fixed glass over the rest. */
function balconyDoor(b: Buffers, f: Frame, o: Opening, wall: Wall, startLeaf: StartLeaf) {
  const half = o.width / 2;
  const depth = Math.min(0.08, wall.thickness * 0.7);
  frameOf(b.dark, f, [-half, half], [-depth / 2, depth / 2], [0, o.height], 0.045, false);
  const atStart = o.swing !== "right";
  const clear = half - 0.045;
  const leafW = balconyLeafWidth(o, clear);
  const y: Range = [0.01, o.height - 0.05];
  const side = o.swingSide === "back" ? -1 : 1;
  if (leafW < 2 * clear - 0.1) {
    const s: Range = atStart ? [-clear + leafW, clear] : [-clear, clear - leafW];
    panel(b, "dark", f, s, [-0.02, 0.02], y);
  }
  const leaf = leafFrame(f, atStart ? -clear : clear, atStart ? 1 : -1, side, depth);
  startLeaf(swingOf(f, leaf, atStart ? 1 : -1, side));
  panel(b, "dark", leaf, [0, leafW - 0.004], [0.002, 0.046], y, 0.07);
  handle(b.white, leaf, leafW - 0.04, 0.002, 0.046);
}

const POST_SPACING = 1.15;

/** Balcony railing: posts, top and bottom rails and glass infill along the wall axis. */
function railing(b: Buffers, wall: Wall, ends: { a: boolean; b: boolean }) {
  const len = distance(wall.a, wall.b);
  if (len < 0.05) return;
  const dir = normalize(sub(wall.b, wall.a));
  const f: Frame = { o: wall.a, dir, normal: perp(dir) };
  const h = wall.height;
  const n = Math.max(1, Math.round(len / POST_SPACING));
  for (let i = 0; i <= n; i++) {
    if ((i === 0 && !ends.a) || (i === n && !ends.b)) continue;
    const s = (len * i) / n;
    box(b.dark, f, [s - 0.02, s + 0.02], [-0.02, 0.02], [0, h - 0.035]);
  }
  box(b.dark, f, [-0.03, len + 0.03], [-0.03, 0.03], [h - 0.035, h]);
  box(b.dark, f, [0, len], [-0.015, 0.015], [0.07, 0.1]);
  glazing(b, f, [0.02, len - 0.02], 0, [0.1, h - 0.035]);
}

export interface Joinery {
  geometries: Record<JoineryMaterial, BufferGeometry>;
  pieces: JoineryPiece[];
  /** True when there is nothing to draw. */
  empty: boolean;
}

/** All doors, windows and railings of a floor, merged per material. */
export function buildJoinery(floor: Pick<Floor, "walls" | "openings" | "rooms">): Joinery {
  const b: Buffers = {
    white: new MeshBuffer(),
    dark: new MeshBuffer(),
    groove: new MeshBuffer(),
    glass: new MeshBuffer(),
  };
  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  const pieces: JoineryPiece[] = [];
  const start = (piece: JoineryPiece) => {
    const index = pieces.push(piece) - 1;
    for (const buffer of Object.values(b)) buffer.piece = index;
  };
  for (const o of floor.openings) {
    const wall = walls.get(o.wallId);
    if (!wall || wall.kind === "railing" || o.width < 0.3) continue;
    const dir = normalize(sub(wall.b, wall.a));
    const f: Frame = { o: add(wall.a, scale(dir, o.offset)), dir, normal: perp(dir) };
    const piece: JoineryPiece = {
      wallId: wall.id,
      openingId: o.id,
      center: { x: f.o.x, y: o.sill + o.height / 2, z: f.o.y },
    };
    start(piece);
    const startLeaf: StartLeaf = (leaf) => start({ ...piece, leaf });
    if (o.type === "door") door(b, f, o, wall, isEntrance(o, f, wall, floor), startLeaf);
    else if (o.type === "window") window_(b, f, o, wall);
    else if (o.type === "sliding_door") slidingDoor(b, f, o, wall, startLeaf);
    else if (o.type === "balcony_door") balconyDoor(b, f, o, wall, startLeaf);
    else if (o.width < 1.6 && o.height < wall.height - 0.05)
      lining(b.white, f, o.width, o.height, wall.thickness);
  }
  const rails = floor.walls.filter((w) => w.kind === "railing");
  // Posts only at corners between railings; a railing that meets a wall is fixed to it.
  const near = (p: Vec2, w: Wall) => distance(p, w.a) < 0.02 || distance(p, w.b) < 0.02;
  const corner = (p: Vec2, self: Wall) => rails.some((r) => r !== self && near(p, r));
  for (const w of rails) {
    const mid = scale(add(w.a, w.b), 0.5);
    start({ wallId: w.id, center: { x: mid.x, y: w.height / 2, z: mid.y } });
    railing(b, w, { a: corner(w.a, w), b: corner(w.b, w) });
  }
  return {
    geometries: {
      white: toGeometry([b.white]),
      dark: toGeometry([b.dark]),
      groove: toGeometry([b.groove]),
      glass: toGeometry([b.glass]),
    },
    pieces,
    empty: !b.white.vertexCount && !b.dark.vertexCount,
  };
}

/** Colours of the opaque joinery, painted per vertex so that all of it is one draw call. */
const SOLID_COLOURS = {
  white: "#f3f1ec",
  dark: "#26282b",
  groove: "#a8a398",
  baseboard: "#f4f1ec",
} as const;

/** Frames, leaves, railings and baseboards as one vertex-coloured geometry; null when empty. */
export function solidJoinery(
  parts: Partial<Record<keyof typeof SOLID_COLOURS, BufferGeometry>>,
): BufferGeometry | null {
  const sources: BufferGeometry[] = [];
  const painted = Object.entries(parts).flatMap(([kind, source]) => {
    const n = source.getAttribute("position")?.count ?? 0;
    if (!n) return [];
    sources.push(source);
    const g = source.clone();
    g.clearGroups();
    const c = new Color(SOLID_COLOURS[kind as keyof typeof SOLID_COLOURS]);
    const data = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(data, i * 3);
    g.setAttribute("color", new Float32BufferAttribute(data, 3));
    return [g];
  });
  if (!painted.length) return null;
  const merged = mergeGeometries(painted);
  setVertexTags(merged, joinTags(sources));
  for (const g of painted) g.dispose();
  return merged;
}

/** A door in an outer wall with a room on one side only leads out of the flat. */
function isEntrance(o: Opening, f: Frame, wall: Wall, floor: Pick<Floor, "rooms">): boolean {
  const beside = [1, -1].filter((side) => {
    const p = add(f.o, scale(f.normal, side * (wall.thickness / 2 + 0.15)));
    return floor.rooms.some((r) => pointInPolygon(p, r.polygon));
  });
  return floor.rooms.length > 0 && beside.length === 1 && o.type === "door";
}
