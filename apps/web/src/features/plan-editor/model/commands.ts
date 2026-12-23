import {
  add,
  distance,
  normalize,
  normalizeFloor,
  pointKey,
  scale,
  sub,
  type Floor,
  type Opening,
  type Plan,
  type Room,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";

/**
 * Pure editing commands on a plan's first floor. Every command returns a new, normalized plan
 * (junctions split, corners welded, rooms re-detected with names kept) and Turkish warnings.
 */
export interface EditResult {
  plan: Plan;
  warnings: string[];
}

export type WallKind = Wall["kind"];
export type OpeningType = Opening["type"];

export const WALL_THICKNESS: Record<WallKind, number> = {
  exterior: 0.25,
  interior: 0.12,
  railing: 0.06,
};
/** Balcony parapet height (m). */
export const RAILING_HEIGHT = 1.05;

export const OPENING_DEFAULTS: Record<
  "door" | "window",
  Pick<Opening, "width" | "height" | "sill" | "swing">
> = {
  door: { width: 0.9, height: 2.1, sill: 0, swing: "left" },
  window: { width: 1.2, height: 1.3, sill: 0.9, swing: "none" },
};

/** Clear space kept between two openings and between an opening and the wall end (m). */
const OPENING_GAP = 0.05;

export function emptyPlan(name = "Yeni plan"): Plan {
  return {
    version: 1,
    id: `plan_${Date.now().toString(36)}`,
    name,
    source: { format: "manual", fileName: "" },
    floors: [
      {
        id: "f0",
        name: "Zemin kat",
        elevation: 0,
        walls: [],
        openings: [],
        rooms: [],
        furniture: [],
      },
    ],
    settings: { defaultWallHeight: 2.7, northAngle: 0, timeOfDay: 14 },
  };
}

export const floorOf = (plan: Plan): Floor => plan.floors[0]!;

let idCounter = 0;
/** Id unique within `taken` (and very likely across sessions). */
export function newId(prefix: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  let id: string;
  do id = `${prefix}${(++idCounter).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  while (used.has(id));
  return id;
}

function commit(plan: Plan, floor: Floor): EditResult {
  const warnings: string[] = [];
  const normalized = normalizeFloor(floor, {}, warnings);
  return { plan: { ...plan, floors: [normalized, ...plan.floors.slice(1)] }, warnings };
}

const withFloor = (plan: Plan, patch: Partial<Floor>): EditResult =>
  commit(plan, { ...floorOf(plan), ...patch });

export const wallLength = (w: Wall) => distance(w.a, w.b);

export function addWall(
  plan: Plan,
  a: Vec2,
  b: Vec2,
  kind: WallKind = "interior",
  thickness = WALL_THICKNESS[kind],
): EditResult {
  const floor = floorOf(plan);
  if (distance(a, b) < 0.05) return { plan, warnings: [] };
  const wall: Wall = {
    id: newId(
      "w",
      floor.walls.map((w) => w.id),
    ),
    a,
    b,
    kind,
    thickness,
    height: kind === "railing" ? RAILING_HEIGHT : plan.settings.defaultWallHeight,
  };
  return withFloor(plan, { walls: [...floor.walls, wall] });
}

/** Moves every wall end point at `from` (a shared corner moves all its walls). */
export function moveVertex(plan: Plan, from: Vec2, to: Vec2): EditResult {
  const key = pointKey(from);
  const floor = floorOf(plan);
  const walls = floor.walls.map((w) => ({
    ...w,
    a: pointKey(w.a) === key ? to : w.a,
    b: pointKey(w.b) === key ? to : w.b,
  }));
  return withFloor(plan, { walls });
}

/** Translates a wall; its corners move, so connected walls stretch with it. */
export function moveWall(plan: Plan, wallId: string, delta: Vec2): EditResult {
  const floor = floorOf(plan);
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return { plan, warnings: [] };
  const ka = pointKey(wall.a);
  const kb = pointKey(wall.b);
  const move = (p: Vec2) => (pointKey(p) === ka || pointKey(p) === kb ? add(p, delta) : p);
  const walls = floor.walls.map((w) => ({ ...w, a: move(w.a), b: move(w.b) }));
  return withFloor(plan, { walls });
}

/** Splits a wall at the projection of `p` (openings stay where they are in the world). */
export function splitWall(plan: Plan, wallId: string, p: Vec2): EditResult {
  const floor = floorOf(plan);
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return { plan, warnings: [] };
  const len = wallLength(wall);
  const dir = normalize(sub(wall.b, wall.a));
  const t = Math.min(
    len - 0.05,
    Math.max(0.05, (p.x - wall.a.x) * dir.x + (p.y - wall.a.y) * dir.y),
  );
  if (len < 0.1) return { plan, warnings: [] };
  const mid = add(wall.a, scale(dir, t));
  const ids = floor.walls.map((w) => w.id);
  const first: Wall = { ...wall, id: newId("w", ids), b: mid };
  const second: Wall = { ...wall, id: newId("w", [...ids, first.id]), a: mid };
  const openings = floor.openings.map((o) => {
    if (o.wallId !== wallId) return o;
    return o.offset <= t
      ? { ...o, wallId: first.id }
      : { ...o, wallId: second.id, offset: o.offset - t };
  });
  const walls = floor.walls.flatMap((w) => (w.id === wallId ? [first, second] : [w]));
  // Touching collinear walls are not merged by normalize, so the split survives.
  return withFloor(plan, { walls, openings });
}

export function deleteWall(plan: Plan, wallId: string): EditResult {
  const floor = floorOf(plan);
  return withFloor(plan, {
    walls: floor.walls.filter((w) => w.id !== wallId),
    openings: floor.openings.filter((o) => o.wallId !== wallId),
  });
}

export function updateWall(
  plan: Plan,
  wallId: string,
  patch: Partial<Pick<Wall, "thickness" | "kind" | "height" | "confidence">> & { length?: number },
): EditResult {
  const floor = floorOf(plan);
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return { plan, warnings: [] };
  const { length, ...rest } = patch;
  // Turning a wall into a railing (or back) changes its body too.
  if (rest.kind && (rest.kind === "railing") !== (wall.kind === "railing")) {
    rest.thickness ??= WALL_THICKNESS[rest.kind];
    rest.height ??= rest.kind === "railing" ? RAILING_HEIGHT : plan.settings.defaultWallHeight;
  }
  let result = withFloor(plan, {
    walls: floor.walls.map((w) => (w.id === wallId ? { ...w, ...rest } : w)),
  });
  if (length !== undefined && length > 0.05) {
    const dir = normalize(sub(wall.b, wall.a));
    result = moveVertex(result.plan, wall.b, add(wall.a, scale(dir, length)));
  }
  return result;
}

/** Marks every wall and opening as checked by the user (importer confidence → 1). */
export function confirmAll(plan: Plan): EditResult {
  const floor = floorOf(plan);
  return withFloor(plan, {
    walls: floor.walls.map((w) => (w.confidence === undefined ? w : { ...w, confidence: 1 })),
    openings: floor.openings.map((o) => (o.confidence === undefined ? o : { ...o, confidence: 1 })),
  });
}

/** Valid centre offset for an opening of `width` on `wall`, or null if it does not fit. */
export function fitOpening(
  floor: Floor,
  wall: Wall,
  width: number,
  offset: number,
  ignoreId?: string,
): number | null {
  const len = wallLength(wall);
  const half = width / 2 + OPENING_GAP;
  if (len < 2 * half) return null;
  const c = Math.min(len - half, Math.max(half, offset));
  const others = floor.openings.filter((o) => o.wallId === wall.id && o.id !== ignoreId);
  const clash = others.some((o) => Math.abs(o.offset - c) < o.width / 2 + width / 2 + OPENING_GAP);
  return clash ? null : c;
}

export function addOpening(
  plan: Plan,
  wallId: string,
  type: "door" | "window",
  offset: number,
): EditResult | null {
  const floor = floorOf(plan);
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  const d = OPENING_DEFAULTS[type];
  const c = fitOpening(floor, wall, d.width, offset);
  if (c === null) return null;
  const opening: Opening = {
    id: newId(
      type === "door" ? "d" : "win",
      floor.openings.map((o) => o.id),
    ),
    wallId,
    type,
    offset: c,
    ...d,
    swingSide: "front",
  };
  return withFloor(plan, { openings: [...floor.openings, opening] });
}

export function moveOpening(plan: Plan, openingId: string, offset: number): EditResult {
  const floor = floorOf(plan);
  const o = floor.openings.find((x) => x.id === openingId);
  const wall = o && floor.walls.find((w) => w.id === o.wallId);
  if (!o || !wall) return { plan, warnings: [] };
  const c = fitOpening(floor, wall, o.width, offset, o.id);
  if (c === null) return { plan, warnings: [] };
  return withFloor(plan, {
    openings: floor.openings.map((x) => (x.id === openingId ? { ...x, offset: c } : x)),
  });
}

export function updateOpening(
  plan: Plan,
  openingId: string,
  patch: Partial<Omit<Opening, "id" | "wallId" | "offset">>,
): EditResult {
  const floor = floorOf(plan);
  const o = floor.openings.find((x) => x.id === openingId);
  const wall = o && floor.walls.find((w) => w.id === o.wallId);
  if (!o || !wall) return { plan, warnings: [] };
  const next = { ...o, ...patch };
  const c = fitOpening(floor, wall, next.width, o.offset, o.id);
  if (c === null) return { plan, warnings: ["Bu genişlik duvara sığmıyor."] };
  return withFloor(plan, {
    openings: floor.openings.map((x) => (x.id === openingId ? { ...next, offset: c } : x)),
  });
}

export function deleteOpening(plan: Plan, openingId: string): EditResult {
  const floor = floorOf(plan);
  return withFloor(plan, { openings: floor.openings.filter((o) => o.id !== openingId) });
}

export function updateRoom(
  plan: Plan,
  roomId: string,
  patch: Partial<Pick<Room, "name" | "type" | "floorMaterial" | "wallMaterial">>,
): EditResult {
  const floor = floorOf(plan);
  return withFloor(plan, {
    rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
  });
}

/**
 * Scales the whole plan about the origin (scale calibration). Openings and furniture keep their
 * sizes; furniture moves with its room.
 */
export function scalePlan(plan: Plan, factor: number): EditResult {
  if (!(factor > 0) || !Number.isFinite(factor)) return { plan, warnings: [] };
  const floor = floorOf(plan);
  const s = (p: Vec2) => scale(p, factor);
  const source = { ...plan.source };
  if (source.pixelsPerMeter) source.pixelsPerMeter /= factor;
  if (source.imageTransform) {
    source.imageTransform = {
      ...source.imageTransform,
      x: source.imageTransform.x * factor,
      y: source.imageTransform.y * factor,
    };
  }
  return withFloor(
    { ...plan, source },
    {
      walls: floor.walls.map((w) => ({ ...w, a: s(w.a), b: s(w.b) })),
      openings: floor.openings.map((o) => ({ ...o, offset: o.offset * factor })),
      rooms: floor.rooms.map((r) => ({ ...r, polygon: r.polygon.map(s) })),
      furniture: floor.furniture.map((f) => ({
        ...f,
        position: { ...f.position, x: f.position.x * factor, z: f.position.z * factor },
      })),
    },
  );
}

/** World position of an opening's centre. */
export function openingCenter(wall: Wall, offset: number): Vec2 {
  return add(wall.a, scale(normalize(sub(wall.b, wall.a)), offset));
}
