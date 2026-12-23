import {
  axesOf,
  baseHeight,
  convexOverlap,
  FLAT_ITEM_HEIGHT,
  footprint,
  footprintCorners,
  rotationFacing,
  stretchedSpec,
  type FurnitureSpec,
  type PlacedItem,
} from "./furniture";
import { insetRoomPolygon, pointInPolygon, polygonArea } from "./geometry";
import type { Floor, FurnitureInstance, Opening, Room, Vec2 } from "./schema";
import { add, dot, scale, sub } from "./vec";

/*
 * From furniture drawn on a plan (or none) to placed catalog items.
 *
 * `furnishFloor` turns drawn symbols into models: each is fitted to the drawn size, set against
 * the wall it was drawn at, and completed the way a home is (a television on its unit, lamps on
 * the bedside tables, wall cabinets over the counter, curtains at the windows). Rooms without
 * any drawn furniture can be laid out automatically; the layout produces the same kind of
 * "drawn" items, so both go through one placement.
 */

export type DrawnKind =
  | "bed_double"
  | "bed_single"
  | "nightstand"
  | "wardrobe"
  | "sofa"
  | "armchair"
  | "coffee_table"
  | "dining_table"
  | "round_table"
  | "chair"
  | "rug"
  | "tv_unit"
  | "counter"
  | "sink"
  | "hob"
  | "fridge"
  | "toilet"
  | "basin"
  | "bathtub"
  | "shower"
  | "washer"
  | "desk"
  | "plant";

export interface DrawnFurniture {
  kind: DrawnKind;
  /** Centre of the drawn footprint (m). */
  x: number;
  y: number;
  /** Direction the front faces (unit, plan axes). */
  front: Vec2;
  /** Width across the front and depth from back to front (m). */
  w: number;
  d: number;
  roomId?: string;
}

/** Catalog item id → its size and placement; undefined when the catalog does not have it. */
export type SpecLookup = (id: string) => FurnitureSpec | undefined;

export interface FurnishOptions {
  /**
   * Also lay out rooms without furniture and rooms that miss their main piece (a bedroom with
   * only a wardrobe). Default: only what is drawn.
   */
  fillEmptyRooms?: boolean;
  /** Curtains, lamps, pictures and other finishing pieces (default true). */
  decorate?: boolean;
  wallHeight?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const len = (v: Vec2) => Math.hypot(v.x, v.y);

/** One straight inner face of a room, with the direction into the room. */
interface Edge {
  a: Vec2;
  dir: Vec2;
  normal: Vec2;
  length: number;
}

function roomEdges(inner: readonly Vec2[]): Edge[] {
  return inner.flatMap((a, i) => {
    const b = inner[(i + 1) % inner.length]!;
    const d = sub(b, a);
    const length = len(d);
    if (length < 0.05) return [];
    const dir = scale(d, 1 / length);
    const n = { x: -dir.y, y: dir.x };
    const mid = add(a, scale(d, 0.5));
    const normal = pointInPolygon(add(mid, scale(n, 0.02)), inner) ? n : scale(n, -1);
    return [{ a, dir, normal, length }];
  });
}

/** An opening seen from inside a room: the edge it is in and its extent along that edge. */
interface RoomOpening {
  opening: Opening;
  edge: Edge;
  s0: number;
  s1: number;
}

interface RoomInfo {
  room: Room;
  inner: Vec2[];
  edges: Edge[];
  openings: RoomOpening[];
  area: number;
}

function describeRoom(room: Room, floor: Pick<Floor, "walls" | "openings">): RoomInfo {
  const inner = insetRoomPolygon(room.polygon, floor.walls);
  const edges = roomEdges(inner);
  const openings: RoomOpening[] = [];
  for (const o of floor.openings) {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const d = sub(w.b, w.a);
    const c = add(w.a, scale(d, o.offset / (len(d) || 1)));
    for (const edge of edges) {
      const rel = sub(c, edge.a);
      const s = dot(rel, edge.dir);
      if (Math.abs(dot(rel, edge.normal)) > w.thickness / 2 + 0.08) continue;
      if (Math.abs(dot(d, edge.dir)) < 0.95 * len(d) || s < 0 || s > edge.length) continue;
      openings.push({ opening: o, edge, s0: s - o.width / 2, s1: s + o.width / 2 });
      break;
    }
  }
  return { room, inner, edges, openings, area: Math.abs(polygonArea(inner)) };
}

const isGlazing = (o: Opening) =>
  o.type === "window" || o.type === "sliding_door" || o.type === "balcony_door";

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

interface Fit {
  scale?: number;
  stretch?: number;
  y?: number;
  materials?: Record<string, string>;
}

class Placer {
  readonly out: FurnitureInstance[] = [];
  readonly placed: PlacedItem[] = [];
  private readonly catalogIds = new Map<string, string>();
  private n = 0;

  constructor(
    private readonly specs: SpecLookup,
    private readonly wallHeight: number,
    private readonly prefix: string,
    existing: readonly FurnitureInstance[],
  ) {
    for (const f of existing) {
      const spec = specs(f.catalogId);
      if (spec) this.track(f, spec);
    }
  }

  private track(f: FurnitureInstance, spec: FurnitureSpec) {
    this.catalogIds.set(f.id, f.catalogId);
    this.placed.push({
      id: f.id,
      position: f.position,
      rotationY: f.rotationY,
      scale: f.scale,
      spec: stretchedSpec(spec, f.stretch),
    });
  }

  spec(id: string) {
    return this.specs(id);
  }

  /** First of the ids the catalog has. */
  pick(...ids: string[]): string | undefined {
    return ids.find((id) => this.specs(id));
  }

  add(id: string | undefined, c: Vec2, front: Vec2, roomId: string | undefined, fit: Fit = {}) {
    const spec = id && this.specs(id);
    if (!id || !spec) return null;
    const k = fit.scale ?? 1;
    const point = { x: c.x, z: c.y };
    const y = fit.y ?? baseHeight(spec, point, this.placed, this.wallHeight, k);
    const item: FurnitureInstance = {
      id: `${this.prefix}${this.n++}`,
      catalogId: id,
      position: { x: c.x, y, z: c.y },
      rotationY: rotationFacing(front),
      scale: k,
      materialOverrides: fit.materials ?? {},
      ...(fit.stretch && Math.abs(fit.stretch - 1) > 0.005 ? { stretch: fit.stretch } : {}),
      ...(roomId ? { roomId } : {}),
    };
    this.out.push(item);
    this.track(item, spec);
    return item;
  }

  /** Solid furniture in a room, for the layout to work around. */
  standing(room: Room) {
    return this.placed
      .filter((q) => pointInPolygon({ x: q.position.x, y: q.position.z }, room.polygon))
      .filter((q) => q.spec.placement === "floor" && q.spec.dimensions.h >= FLAT_ITEM_HEIGHT)
      .map((q) => ({
        kind: kindOf(this.catalogIds.get(q.id) ?? ""),
        poly: footprintCorners(footprint(q.position, q.rotationY, q.spec, q.scale)),
      }));
  }

  /** Something solid already stands (partly) in this footprint and height range. */
  blocked(poly: readonly Vec2[], y0: number, y1: number): boolean {
    return this.placed.some((p) => {
      const h = p.spec.dimensions.h * p.scale;
      if (h < FLAT_ITEM_HEIGHT || p.position.y + h <= y0 + 0.01 || p.position.y >= y1 - 0.01)
        return false;
      return convexOverlap(
        poly,
        footprintCorners(footprint(p.position, p.rotationY, p.spec, p.scale)),
      );
    });
  }
}

const rectOf = (c: Vec2, front: Vec2, w: number, d: number): Vec2[] =>
  footprintCorners({
    center: c,
    ...axesOf(rotationFacing(front)),
    halfW: w / 2,
    halfD: d / 2,
  });

/**
 * Sets a footprint against the walls of its room: the back onto the wall it was drawn at (the
 * drawing and the wall thickness never match to the centimetre) and the sides out of the walls.
 */
function settle(
  c0: Vec2,
  front: Vec2,
  w: number,
  d: number,
  edges: readonly Edge[],
  opts: { back?: boolean } = {},
): { c: Vec2; back: Edge | null } {
  let c = c0;
  let back: Edge | null = null;
  const { u } = axesOf(rotationFacing(front));
  if (opts.back !== false) {
    let best: { e: Edge; gap: number } | null = null;
    for (const e of edges) {
      if (dot(e.normal, front) < 0.95) continue;
      const rel = sub(c, e.a);
      const s = dot(rel, e.dir);
      if (s < -0.1 || s > e.length + 0.1) continue;
      const gap = dot(rel, e.normal) - d / 2;
      if (gap < -0.45 || gap > 0.28) continue;
      if (!best || Math.abs(gap) < Math.abs(best.gap)) best = { e, gap };
    }
    if (best) {
      c = sub(c, scale(best.e.normal, best.gap - 0.005));
      back = best.e;
    }
  }
  for (const e of edges) {
    const side = dot(e.normal, u);
    if (Math.abs(side) < 0.95) continue;
    const rel = sub(c, e.a);
    const s = dot(rel, e.dir);
    if (s < -d / 2 + 0.05 || s > e.length + d / 2 - 0.05) continue;
    const gap = dot(rel, e.normal) - w / 2;
    if (gap > -0.45 && gap < 0.07) c = sub(c, scale(e.normal, gap - 0.004));
  }
  return { c, back };
}

/** Item of a fixed model size drawn at a given place: its back edge stays where it was drawn. */
const fromBack = (i: DrawnFurniture, d: number): Vec2 =>
  add({ x: i.x, y: i.y }, scale(i.front, (d - i.d) / 2));

function placeOne(p: Placer, i: DrawnFurniture, info: RoomInfo): void {
  const roomId = info.room.id;
  const edges = info.edges;
  const c = { x: i.x, y: i.y };
  /** Against the wall, width fitted to the drawing by stretching the model. */
  const standing = (id: string | undefined, lo = 0.8, hi = 1.3, fit: Fit = {}) => {
    const spec = id && p.spec(id);
    if (!spec) return null;
    const k = fit.scale ?? 1;
    const stretch = clamp(i.w / (spec.dimensions.w * k), lo, hi);
    const w = spec.dimensions.w * k * stretch;
    const d = spec.dimensions.d * k;
    const s = settle(fromBack(i, d), i.front, w, d, edges);
    return p.add(id, s.c, i.front, roomId, { ...fit, stretch });
  };
  /** A run of equal modules side by side. */
  const modules = (id: string | undefined, nominal: number) => {
    const spec = id && p.spec(id);
    if (!spec) return;
    const d = spec.dimensions.d;
    const s = settle(fromBack(i, d), i.front, i.w, d, edges);
    const { u } = axesOf(rotationFacing(i.front));
    // Cabinets drawn shallower than the model meet in the corner: the later one starts beside it.
    let run = i.w;
    let mid = s.c;
    const h = spec.dimensions.h;
    for (let cut = 0; cut <= 0.8; cut += 0.1) {
      const free = [0.5, -0.5]
        .map((k) => add(s.c, scale(u, k * cut)))
        .find((c) => !p.blocked(rectOf(c, i.front, i.w - cut - 0.01, d), 0, h));
      if (!free || i.w - cut < 0.7 * nominal) continue;
      run = i.w - cut;
      mid = free;
      break;
    }
    const n = Math.max(1, Math.round(run / nominal));
    const w = run / n;
    for (let k = 0; k < n; k++)
      p.add(id, add(mid, scale(u, (k - (n - 1) / 2) * w)), i.front, roomId, {
        stretch: w / spec.dimensions.w,
      });
  };
  const round = (id: string | undefined, lo: number, hi: number) => {
    const spec = id && p.spec(id);
    if (spec)
      p.add(id, c, i.front, roomId, {
        scale: clamp(Math.max(i.w, i.d) / spec.dimensions.w, lo, hi),
      });
  };

  switch (i.kind) {
    case "bed_double":
      standing(p.pick("bed_double"), 0.84, 1.2);
      return;
    case "bed_single":
      standing(p.pick("bed_single"), 0.84, 1.35);
      return;
    case "nightstand": {
      const n = standing(p.pick("nightstand_oak", "nightstand"), 0.8, 1.15);
      if (n) p.add("lamp_table", { x: n.position.x, y: n.position.z }, i.front, roomId);
      return;
    }
    case "wardrobe":
      modules(p.pick("wardrobe_oak", "wardrobe"), 1);
      return;
    case "sofa":
      standing(p.pick("sofa_modern", "sofa_02"), 0.75, 1.35);
      return;
    case "armchair":
      standing(p.pick("modern_armchair", "armchair_01"), 0.9, 1.15);
      return;
    case "coffee_table": {
      const isRound = Math.abs(i.w - i.d) < 0.12 * Math.max(i.w, i.d);
      if (isRound) round(p.pick("coffee_table_oak", "coffee_table_round"), 0.8, 1.35);
      else {
        const id = p.pick("coffee_table_modern");
        const spec = id && p.spec(id);
        if (spec)
          p.add(id, c, i.front, roomId, { stretch: clamp(i.w / spec.dimensions.w, 0.6, 1.3) });
      }
      return;
    }
    case "dining_table": {
      const id = p.pick("dining_table_oak", "dining_table");
      const spec = id && p.spec(id);
      if (spec)
        p.add(id, c, i.front, roomId, { stretch: clamp(i.w / spec.dimensions.w, 0.55, 1.6) });
      return;
    }
    case "round_table":
      if (Math.max(i.w, i.d) < 1) round(p.pick("bistro_table", "round_table"), 0.9, 1.2);
      else round(p.pick("round_table"), 0.75, 1.15);
      return;
    case "chair": {
      const id = p.pick("chair_oak", "dining_chair");
      const spec = id && p.spec(id);
      if (spec) p.add(id, fromBack(i, spec.dimensions.d), i.front, roomId);
      return;
    }
    case "rug": {
      const spec = p.spec("rug");
      if (!spec) return;
      const k = i.d / spec.dimensions.d;
      p.add("rug", c, i.front, roomId, {
        scale: k,
        stretch: i.w / (spec.dimensions.w * k),
        materials: { hali: "hali_krem" },
      });
      return;
    }
    case "tv_unit": {
      const t = standing(p.pick("tv_unit", "tv_cabinet"), 0.6, 1.35);
      if (t) p.add("tv_flat", { x: t.position.x, y: t.position.z }, i.front, roomId);
      return;
    }
    case "fridge":
      standing(p.pick("fridge"), 0.84, 1.1);
      return;
    case "toilet":
      standing(p.pick("toilet"), 1, 1);
      return;
    case "basin":
      standing(p.pick("bathroom_sink"), 0.7, 1.5);
      return;
    case "bathtub":
      standing(p.pick("bathtub"), 0.8, 1.15);
      return;
    case "shower":
      standing(p.pick("shower"), 0.8, 1.35);
      return;
    case "washer":
      standing(p.pick("washer"), 1, 1);
      return;
    case "desk":
      standing(p.pick("desk_oak", "office_desk"), 0.75, 1.4);
      return;
    case "plant": {
      const id = p.pick("plant_floor", "plant_small");
      const spec = id && p.spec(id);
      if (!spec) return;
      const k = clamp(Math.max(i.w, i.d) / spec.dimensions.w, 0.75, 1.25);
      const s = settle(c, i.front, spec.dimensions.w * k, spec.dimensions.d * k, edges, {
        back: false,
      });
      p.add(id, s.c, i.front, roomId, { scale: k });
      return;
    }
    case "counter":
    case "sink":
    case "hob":
      return; // runs are laid out as a whole, see placeCounter
  }
}

const COUNTER_MODULE = 0.6;
const SINK_MODULE = 0.8;
const WALL_UNIT_BASE = 1.45;

/** A counter run: sink and hob where they are drawn, base units between, wall units above. */
function placeCounter(
  p: Placer,
  run: DrawnFurniture,
  held: { sink?: DrawnFurniture; hob?: DrawnFurniture },
  info: RoomInfo,
): void {
  const base = p.spec("kitchen_base");
  if (!base) return;
  const roomId = info.room.id;
  const d = base.dimensions.d;
  const { c, back } = settle(fromBack(run, d), run.front, run.w, d, info.edges);
  const { u } = axesOf(rotationFacing(run.front));
  const at = (t: number) => add(c, scale(u, t - run.w / 2));
  const along = (i: DrawnFurniture) => dot(sub({ x: i.x, y: i.y }, c), u) + run.w / 2;

  interface Unit {
    id: string;
    s0: number;
    s1: number;
  }
  const fixed: Unit[] = [];
  const fix = (id: string, t: number, w: number) => {
    if (!p.spec(id) || run.w < w) return;
    let s0 = clamp(t - w / 2, 0, run.w - w);
    // Slivers beside a fixed unit are no cabinets: it moves over to the end of the run.
    if (s0 < 0.22) s0 = 0;
    if (run.w - (s0 + w) < 0.22) s0 = run.w - w;
    for (const f of fixed) {
      if (s0 < f.s1 && s0 + w > f.s0) s0 = t >= (f.s0 + f.s1) / 2 ? f.s1 : f.s0 - w;
      else if (s0 >= f.s1 && s0 - f.s1 < 0.22) s0 = f.s1;
      else if (s0 + w <= f.s0 && f.s0 - s0 - w < 0.22) s0 = f.s0 - w;
    }
    if (s0 < -0.01 || s0 + w > run.w + 0.01) return;
    fixed.push({ id, s0, s1: s0 + w });
  };
  if (held.sink) fix("kitchen_sink", along(held.sink), SINK_MODULE);
  if (held.hob) fix("kitchen_hob", along(held.hob), COUNTER_MODULE);
  fixed.sort((a, b) => a.s0 - b.s0);

  const units: Unit[] = [];
  let t = 0;
  for (const f of [...fixed, { id: "", s0: run.w, s1: run.w }]) {
    const gap = f.s0 - t;
    if (gap > 0.05) {
      const n = Math.max(1, Math.round(gap / COUNTER_MODULE));
      for (let k = 0; k < n; k++)
        units.push({ id: "kitchen_base", s0: t + (gap * k) / n, s1: t + (gap * (k + 1)) / n });
    }
    if (f.id) units.push(f);
    t = f.s1;
  }
  for (const q of units) {
    const spec = p.spec(q.id)!;
    p.add(q.id, at((q.s0 + q.s1) / 2), run.front, roomId, {
      stretch: (q.s1 - q.s0) / spec.dimensions.w,
    });
  }

  // Wall units over the run, left out in front of windows.
  const wall = p.spec("kitchen_wall");
  if (!wall || !back) return;
  const glazed = info.openings
    .filter((o) => o.edge === back)
    .map((o) => {
      const s = [o.s0, o.s1].map(
        (v) => dot(sub(add(back.a, scale(back.dir, v)), c), u) + run.w / 2,
      );
      return [Math.min(...s), Math.max(...s)] as const;
    });
  const offset = (d - wall.dimensions.d) / 2;
  for (const q of units) {
    if (glazed.some(([a, b]) => q.s0 < b + 0.02 && q.s1 > a - 0.02)) continue;
    const id = q.id === "kitchen_hob" ? (p.pick("extractor") ?? "kitchen_wall") : "kitchen_wall";
    const spec = p.spec(id)!;
    const w = q.s1 - q.s0;
    const centre = sub(at((q.s0 + q.s1) / 2), scale(run.front, offset));
    const dz = (spec.dimensions.d - wall.dimensions.d) / 2;
    p.add(id, add(centre, scale(run.front, dz)), run.front, roomId, {
      stretch: w / spec.dimensions.w,
      y: WALL_UNIT_BASE,
    });
  }
}

// ---------------------------------------------------------------------------
// Finishing touches
// ---------------------------------------------------------------------------

const PICTURE_BASE = 1.35;

function decorateRoom(
  p: Placer,
  info: RoomInfo,
  items: readonly DrawnFurniture[],
  standing: readonly FurnitureInstance[],
): void {
  const { room, inner, edges, openings } = info;
  const dry = room.type === "living" || room.type === "bedroom" || room.type === "other";

  const table = items.find((i) => i.kind === "dining_table");
  if (table && room.type !== "balcony") {
    const c = { x: table.x, y: table.y };
    p.add("ceiling_lamp", c, table.front, room.id);
    p.add("vase", c, table.front, room.id);
  }

  /** Something hung over a piece of furniture, unless a window is there. */
  const hang = (id: string, i: DrawnFurniture, y: number) => {
    const spec = p.spec(id);
    if (!spec) return;
    const { w, d, h } = spec.dimensions;
    const { c, back } = settle({ x: i.x, y: i.y }, i.front, i.w, i.d, edges);
    if (!back) return;
    const s = dot(sub(c, back.a), back.dir);
    const taken = openings.some((o) => o.edge === back && s - w / 2 < o.s1 && s + w / 2 > o.s0);
    if (taken || s - w / 2 < 0.05 || s + w / 2 > back.length - 0.05) return;
    const at = add(add(back.a, scale(back.dir, s)), scale(back.normal, d / 2 + 0.004));
    if (!p.blocked(rectOf(at, back.normal, w, d), y, y + h))
      p.add(id, at, back.normal, room.id, { y });
  };
  for (const i of items) {
    if (i.kind === "basin") hang(p.pick("mirror_round", "mirror") ?? "", i, 1.2);
    if (i.kind === "sofa" || i.kind === "bed_double")
      hang(p.pick("picture_modern", "picture_frame") ?? "", i, PICTURE_BASE);
  }

  // A pair of curtains, drawn open, at every window and glazed door of the dry rooms.
  const curtain = p.spec("curtain");
  if (!curtain || !dry || standing.some((f) => f.catalogId === "curtain")) return;
  const { w, d, h } = curtain.dimensions;
  for (const o of openings) {
    if (!isGlazing(o.opening) || o.opening.width < 0.8) continue;
    for (const s of [o.s0 - w * 0.3, o.s1 + w * 0.3]) {
      const t = clamp(s, w / 2 + 0.01, o.edge.length - w / 2 - 0.01);
      const at = add(add(o.edge.a, scale(o.edge.dir, t)), scale(o.edge.normal, d / 2 + 0.03));
      const poly = rectOf(at, o.edge.normal, w, d);
      if (!poly.every((q) => pointInPolygon(q, inner))) continue;
      if (!p.blocked(poly, 0, h)) p.add("curtain", at, o.edge.normal, room.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Automatic layout of empty rooms
// ---------------------------------------------------------------------------

interface Slot {
  x: number;
  y: number;
  front: Vec2;
  edge: Edge;
  /** Middle of the footprint along the edge. */
  s: number;
}

class Layout {
  readonly items: DrawnFurniture[] = [];
  private readonly taken: Vec2[][] = [];
  /** Floor kept free: in front of doors and passages. */
  private readonly clear: Vec2[][];

  constructor(
    readonly info: RoomInfo,
    /** Furniture already standing in the room: kept clear, and no second one of its kind. */
    private readonly present: readonly { kind: DrawnKind | null; poly: Vec2[] }[] = [],
  ) {
    this.taken.push(...present.map((p) => p.poly));
    this.clear = info.openings.flatMap((o) => {
      if (o.opening.type === "window") return [];
      const depth = o.opening.type === "door" || o.opening.type === "balcony_door" ? 0.95 : 0.7;
      const mid = (o.s0 + o.s1) / 2;
      const c = add(add(o.edge.a, scale(o.edge.dir, mid)), scale(o.edge.normal, depth / 2));
      return [rectOf(c, o.edge.normal, o.s1 - o.s0 + 0.1, depth)];
    });
  }

  fits(poly: readonly Vec2[]): boolean {
    return (
      poly.every((q) => pointInPolygon(q, this.info.inner)) &&
      !this.taken.some((t) => convexOverlap(poly, t)) &&
      !this.clear.some((t) => convexOverlap(poly, t))
    );
  }

  /** Free places for a w × d footprint with its back to a wall, `reach` m free in front. */
  slots(w: number, d: number, opts: { reach?: number; tall?: boolean } = {}): Slot[] {
    const out: Slot[] = [];
    for (const edge of this.info.edges) {
      if (edge.length < w + 0.02) continue;
      const steps = Math.max(1, Math.ceil((edge.length - w - 0.02) / 0.1));
      for (let k = 0; k <= steps; k++) {
        const s = w / 2 + 0.01 + ((edge.length - w - 0.02) * k) / steps;
        const at = add(add(edge.a, scale(edge.dir, s)), scale(edge.normal, d / 2 + 0.01));
        if (!this.fits(rectOf(at, edge.normal, w - 0.005, d))) continue;
        if (
          opts.tall &&
          this.info.openings.some((o) => o.edge === edge && s - w / 2 < o.s1 && s + w / 2 > o.s0)
        )
          continue;
        if (opts.reach) {
          const front = add(at, scale(edge.normal, d / 2 + opts.reach / 2 + 0.005));
          const zone = rectOf(front, edge.normal, w - 0.1, opts.reach);
          if (!zone.every((q) => pointInPolygon(q, this.info.inner))) continue;
          if (this.taken.some((t) => convexOverlap(zone, t))) continue;
        }
        out.push({ x: at.x, y: at.y, front: edge.normal, edge, s });
      }
    }
    return out;
  }

  best(slots: readonly Slot[], value: (s: Slot) => number): Slot | null {
    let top: { s: Slot; v: number } | null = null;
    for (const s of slots) {
      const v = value(s);
      if (!top || v > top.v + 1e-9) top = { s, v };
    }
    return top?.s ?? null;
  }

  put(kind: DrawnKind, c: Vec2, front: Vec2, w: number, d: number, solid = true): DrawnFurniture {
    const item = { kind, x: c.x, y: c.y, front, w, d, roomId: this.info.room.id };
    if (this.has(kind)) return item;
    this.items.push(item);
    if (solid) this.taken.push(rectOf(c, front, w, d));
    return item;
  }

  has(kind: DrawnKind): boolean {
    return this.present.some((p) => p.kind === kind);
  }

  /** Distance from a point to the nearest door of the room. */
  doorDistance(c: Vec2): number {
    let best = 9;
    for (const o of this.info.openings) {
      if (o.opening.type === "window") continue;
      const m = add(o.edge.a, scale(o.edge.dir, (o.s0 + o.s1) / 2));
      best = Math.min(best, len(sub(c, m)));
    }
    return best;
  }

  /** Overlap (m) of a stretch of an edge with its windows. */
  behindWindow(s: Slot, w: number): number {
    return this.info.openings
      .filter((o) => o.edge === s.edge)
      .reduce(
        (sum, o) => sum + Math.max(0, Math.min(o.s1, s.s + w / 2) - Math.max(o.s0, s.s - w / 2)),
        0,
      );
  }

  /** Free spot in the open floor, the one with the highest value. */
  free(w: number, d: number, value: (c: Vec2) => number): { c: Vec2; front: Vec2 } | null {
    const xs = this.info.inner.map((q) => q.x);
    const ys = this.info.inner.map((q) => q.y);
    let top: { c: Vec2; front: Vec2; v: number } | null = null;
    for (const front of [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ])
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.15)
        for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.15) {
          const c = { x, y };
          if (!this.fits(rectOf(c, front, w, d))) continue;
          const v = value(c);
          if (!top || v > top.v) top = { c, front, v };
        }
    return top;
  }

  diningTable(w: number, away: Vec2 | null): boolean {
    const spot = this.free(w + 0.3, 2.1, (c) => (away ? len(sub(c, away)) : 0));
    if (!spot) return false;
    const { c, front } = spot;
    const { u } = axesOf(rotationFacing(front));
    this.put("dining_table", c, front, w, 0.9);
    const n = Math.max(1, Math.floor(w / 0.6));
    for (const side of [1, -1])
      for (let k = 0; k < n; k++) {
        const at = add(add(c, scale(u, (k - (n - 1) / 2) * 0.6)), scale(front, side * 0.6));
        this.put("chair", at, scale(front, -side), 0.45, 0.5);
      }
    return true;
  }
}

function layoutBedroom(l: Layout) {
  const double = l.info.area >= 8.5;
  const [w, d] = double ? [1.66, 2.1] : [1.0, 2.1];
  const bed = l.best(l.slots(w, d, { reach: 0.5 }), (s) => {
    const centred = -Math.abs(s.s - s.edge.length / 2) / s.edge.length;
    return 0.5 * l.doorDistance(s) + (double ? 1.2 * centred : 0) - l.behindWindow(s, w);
  });
  if (!bed) return;
  l.put(double ? "bed_double" : "bed_single", bed, bed.front, w, d);
  const { u } = axesOf(rotationFacing(bed.front));
  const back = add(bed, scale(bed.front, -d / 2));
  for (const k of double ? [1, -1] : [1, -1].slice(0, 1)) {
    const c = add(add(back, scale(u, k * (w / 2 + 0.26))), scale(bed.front, 0.21));
    if (l.fits(rectOf(c, bed.front, 0.45, 0.4))) l.put("nightstand", c, bed.front, 0.45, 0.4);
  }
  for (const width of [2.4, 2, 1.6, 1]) {
    const slot = l.best(
      l.slots(width, 0.6, { reach: 0.6, tall: true }),
      (s) =>
        Math.min(s.s - width / 2, s.edge.length - s.s - width / 2) * -1 + 0.1 * len(sub(s, bed)),
    );
    if (!slot) continue;
    l.put("wardrobe", slot, slot.front, width, 0.6);
    break;
  }
  if (!double) {
    const desk = l.best(l.slots(1.2, 0.6, { reach: 0.7 }), (s) => l.behindWindow(s, 1.2));
    if (desk) {
      l.put("desk", desk, desk.front, 1.2, 0.6);
      l.put("chair", add(desk, scale(desk.front, 0.5)), scale(desk.front, -1), 0.45, 0.5);
    }
  }
}

function layoutLiving(l: Layout) {
  const sofaW = l.info.area > 14 ? 2.2 : 1.8;
  const opposite = (s: Slot) => {
    // Wall facing the sofa within a comfortable viewing distance.
    let best: { edge: Edge; gap: number } | null = null;
    for (const e of l.info.edges) {
      if (dot(e.normal, s.front) > -0.95) continue;
      const rel = sub(s, e.a);
      const t = dot(rel, e.dir);
      const gap = dot(rel, e.normal);
      if (t < 0.9 || t > e.length - 0.9 || gap < 1) continue;
      if (!best || gap < best.gap) best = { edge: e, gap };
    }
    return best;
  };
  const sofa = l.best(l.slots(sofaW, 0.92, { reach: 1.3 }), (s) => {
    const o = opposite(s);
    const view = o ? 1 - Math.abs(o.gap - 3) * 0.35 : -1.5;
    return view - 0.8 * l.behindWindow(s, sofaW) + 0.1 * l.doorDistance(s);
  });
  if (!sofa) return;
  l.put("sofa", sofa, sofa.front, sofaW, 0.92);
  const table = add(sofa, scale(sofa.front, 0.46 + 0.8));
  l.put("rug", add(sofa, scale(sofa.front, 0.46 + 0.7)), sofa.front, sofaW + 0.3, 1.8, false);
  if (l.fits(rectOf(table, sofa.front, 0.8, 0.8)))
    l.put("coffee_table", table, sofa.front, 0.8, 0.8);
  const o = opposite(sofa);
  const unit = l.best(l.slots(1.8, 0.4), (s) =>
    o && s.edge === o.edge ? 5 - len(sub(s, add(sofa, scale(sofa.front, o.gap)))) : -9,
  );
  if (o && unit && unit.edge === o.edge) l.put("tv_unit", unit, unit.front, 1.8, 0.4);
  if (l.info.area > 17) l.diningTable(l.info.area > 24 ? 1.8 : 1.4, sofa);
  const plant = l.best(l.slots(0.5, 0.5), (s) => {
    const corner = Math.min(s.s, s.edge.length - s.s);
    return -corner * 2 + 0.2 * l.doorDistance(s);
  });
  if (plant) l.put("plant", plant, plant.front, 0.5, 0.5);
}

function layoutKitchen(l: Layout) {
  let run: Slot | null = null;
  let width = 0;
  for (
    width = Math.min(4.2, Math.max(...l.info.edges.map((e) => e.length)) - 0.02);
    width >= 1.8;
    width -= 0.2
  ) {
    run = l.best(l.slots(width, 0.62, { reach: 0.8 }), (s) => l.behindWindow(s, width));
    if (run) break;
  }
  if (!run) return;
  const { u } = axesOf(rotationFacing(run.front));
  const at = (t: number) => add(run, scale(u, t - width / 2));
  const fridge = width >= 2.4 ? 0.7 : 0;
  if (fridge) l.put("fridge", at(fridge / 2), run.front, 0.7, 0.68);
  const L = width - fridge;
  l.put("counter", at(fridge + L / 2), run.front, L, 0.62);
  l.put("sink", at(fridge + L * 0.32), run.front, 0.8, 0.5, false);
  l.put("hob", at(fridge + Math.max(L * 0.75, L * 0.32 + 0.75)), run.front, 0.6, 0.5, false);
  if (l.info.area > 9) l.diningTable(1.4, run);
}

function layoutBath(l: Layout, small: boolean) {
  if (!small) {
    const corner = (s: Slot, w: number) => -Math.min(s.s - w / 2, s.edge.length - s.s - w / 2);
    const tub =
      l.info.area > 5
        ? l.best(l.slots(1.7, 0.75, { reach: 0.6 }), (s) => corner(s, 1.7) * 3 + l.doorDistance(s))
        : null;
    if (tub) l.put("bathtub", tub, tub.front, 1.7, 0.75);
    else {
      const tray = l.best(
        l.slots(0.9, 0.9, { reach: 0.4 }),
        (s) => corner(s, 0.9) * 5 + l.doorDistance(s),
      );
      if (tray) l.put("shower", tray, tray.front, 0.9, 0.9);
    }
  }
  const wc = l.best(
    l.slots(0.6, 0.68, { reach: 0.45 }),
    (s) => 0.5 * l.doorDistance(s) - Math.min(s.s, s.edge.length - s.s),
  );
  if (wc) l.put("toilet", wc, wc.front, 0.6, 0.68);
  const basin = l.best(
    l.slots(0.6, 0.46, { reach: 0.5 }),
    (s) => -0.3 * l.doorDistance(s) - l.behindWindow(s, 0.6),
  );
  if (basin) l.put("basin", basin, basin.front, 0.6, 0.46);
  if (!small && l.info.area > 4.5) {
    const washer = l.best(
      l.slots(0.6, 0.6, { reach: 0.5 }),
      (s) => -Math.min(s.s, s.edge.length - s.s),
    );
    if (washer) l.put("washer", washer, washer.front, 0.6, 0.6);
  }
}

function layoutBalcony(l: Layout) {
  const spot = l.free(1.7, 0.8, () => 0);
  if (spot) {
    const { u } = axesOf(rotationFacing(spot.front));
    l.put("round_table", spot.c, spot.front, 0.7, 0.7);
    for (const k of [1, -1])
      l.put("chair", add(spot.c, scale(u, k * 0.6)), scale(u, -k), 0.45, 0.45);
  }
  const plant = l.best(l.slots(0.5, 0.5), (s) => -Math.min(s.s, s.edge.length - s.s));
  if (plant) l.put("plant", plant, plant.front, 0.5, 0.5);
}

/** Kind of a catalog item, for the pieces the layouts place. */
function kindOf(catalogId: string): DrawnKind | null {
  const kinds: [RegExp, DrawnKind][] = [
    [/^bed_single/, "bed_single"],
    [/^bed_/, "bed_double"],
    [/^wardrobe/, "wardrobe"],
    [/^nightstand/, "nightstand"],
    [/^sofa/, "sofa"],
    [/^tv_(unit|cabinet)/, "tv_unit"],
    [/^coffee_table/, "coffee_table"],
    [/^dining_table/, "dining_table"],
    [/^(round|bistro)_table/, "round_table"],
    [/desk(?!_lamp)/, "desk"],
    [/^rug/, "rug"],
    [/^kitchen_(base|sink|hob)|^stove/, "counter"],
    [/^fridge/, "fridge"],
    [/^toilet/, "toilet"],
    [/^bathroom_sink/, "basin"],
    [/^bathtub/, "bathtub"],
    [/^shower/, "shower"],
    [/^washer/, "washer"],
    [/^plant/, "plant"],
  ];
  return kinds.find(([re]) => re.test(catalogId))?.[1] ?? null;
}

/** What makes a room usable as what it is; without any of these it counts as unfurnished. */
const MAIN_PIECES: Partial<Record<Room["type"], DrawnKind[]>> = {
  living: ["sofa"],
  bedroom: ["bed_double", "bed_single"],
  kitchen: ["counter"],
  bathroom: ["toilet", "bathtub", "shower"],
  wc: ["toilet", "basin"],
  balcony: ["round_table", "dining_table"],
};

/** Furniture for one empty (or barely furnished) room, laid out by its type. */
export function layoutRoom(
  room: Room,
  floor: Pick<Floor, "walls" | "openings">,
  present: readonly { kind: DrawnKind | null; poly: Vec2[] }[] = [],
): DrawnFurniture[] {
  const l = new Layout(describeRoom(room, floor), present);
  switch (room.type) {
    case "bedroom":
      layoutBedroom(l);
      break;
    case "living":
      layoutLiving(l);
      break;
    case "kitchen":
      layoutKitchen(l);
      break;
    case "bathroom":
      layoutBath(l, false);
      break;
    case "wc":
      layoutBath(l, true);
      break;
    case "balcony":
      layoutBalcony(l);
      break;
    default:
      break; // halls, stores and rooms without a type stay empty
  }
  return l.items;
}

// ---------------------------------------------------------------------------

/**
 * Furniture for a floor: the drawn symbols as fitted models plus, on request, a layout for the
 * rooms left empty. Furniture already on the floor is kept and its rooms are not touched.
 * Returns only the new items.
 */
export function furnishFloor(
  floor: Pick<Floor, "walls" | "openings" | "rooms" | "furniture">,
  drawn: readonly DrawnFurniture[],
  specs: SpecLookup,
  options: FurnishOptions = {},
): FurnitureInstance[] {
  const used = new Set(floor.furniture.map((f) => f.id));
  let prefix = "auto";
  for (let k = 1; [...used].some((id) => id.startsWith(`${prefix}_`)); k++) prefix = `auto${k}`;
  const p = new Placer(specs, options.wallHeight ?? 2.7, `${prefix}_`, floor.furniture);
  for (const room of floor.rooms) {
    if (room.polygon.length < 3) continue;
    const standing = floor.furniture.filter((f) =>
      pointInPolygon({ x: f.position.x, y: f.position.z }, room.polygon),
    );
    const main = MAIN_PIECES[room.type];
    const complete = standing.some((f) => {
      const kind = kindOf(f.catalogId);
      return !main || (kind !== null && main.includes(kind));
    });
    if (complete || (standing.length && !options.fillEmptyRooms)) continue;
    let items = drawn.filter((i) =>
      i.roomId ? i.roomId === room.id : pointInPolygon({ x: i.x, y: i.y }, room.polygon),
    );
    if (!items.length && options.fillEmptyRooms) items = layoutRoom(room, floor, p.standing(room));
    if (!items.length) continue;
    const info = describeRoom(room, floor);
    // Rugs first (everything stands on them), then furniture, then what goes on top.
    const order = (i: DrawnFurniture) => (i.kind === "rug" ? 0 : i.kind === "chair" ? 2 : 1);
    for (const i of [...items].sort((a, b) => order(a) - order(b))) placeOne(p, i, info);
    const runs = items.filter((i) => i.kind === "counter").sort((a, b) => b.w - a.w);
    const near = (kind: DrawnKind, r: DrawnFurniture) =>
      items.find(
        (i) =>
          i.kind === kind &&
          pointInPolygon({ x: i.x, y: i.y }, rectOf(r, r.front, r.w + 0.2, r.d + 0.3)),
      );
    const drawnSink = items.some((i) => i.kind === "sink");
    const drawnHob = items.some((i) => i.kind === "hob");
    runs.forEach((r, k) => {
      const { u } = axesOf(rotationFacing(r.front));
      const default_ = (t: number, kind: DrawnKind): DrawnFurniture => ({
        ...r,
        ...add(r, scale(u, (t - 0.5) * r.w)),
        kind,
      });
      const sink = near("sink", r) ?? (!drawnSink && k === 0 ? default_(0.32, "sink") : undefined);
      const hob =
        near("hob", r) ?? (!drawnHob && k === 0 && r.w > 1.6 ? default_(0.76, "hob") : undefined);
      placeCounter(p, r, { sink, hob }, info);
    });
    if (options.decorate ?? true) decorateRoom(p, info, items, standing);
  }
  return p.out;
}
