import type { Floor, Opening, Room, Wall } from "@ev3d/plan-core";
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { buildRoomSurface, buildWallsGeometry, vertexTags, WALL_CAP } from "./buildGeometry";
import { Deformer, FloorReveal, HIDDEN_Y } from "./deform";
import { buildJoinery, solidJoinery } from "./joinery";
import { LOW_WALL } from "./wallView";

const wall = (id: string, a: [number, number], b: [number, number]): Wall => ({
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 0.2,
  height: 2.7,
  kind: "exterior",
});
const walls = [
  wall("w0", [0, 0], [4, 0]),
  wall("w1", [4, 0], [4, 3]),
  wall("w2", [4, 3], [0, 3]),
  wall("w3", [0, 3], [0, 0]),
];
const opening = (extra: Partial<Opening>): Opening => ({
  id: "o",
  wallId: "w0",
  type: "door",
  offset: 2,
  width: 0.9,
  height: 2.1,
  sill: 0,
  swing: "left",
  swingSide: "front",
  ...extra,
});
const room: Room = {
  id: "r",
  name: "Salon",
  type: "living",
  polygon: walls.map((w) => w.a),
  floorMaterial: "parquet_oak",
  wallMaterial: "paint_white",
};
const floor = (o: Partial<Opening>): Pick<Floor, "walls" | "openings" | "rooms"> => ({
  walls,
  openings: [opening(o)],
  rooms: [room],
});
const index = new Map(walls.map((w, i) => [w.id, i]));
const points = (g: BufferGeometry, keep: (i: number) => boolean = () => true) => {
  const p = g.getAttribute("position");
  return Array.from({ length: p.count }, (_, i) => i)
    .filter(keep)
    .map((i) => [p.getX(i), p.getY(i), p.getZ(i)] as const);
};
/** The joinery of one opening and the vertices of its leaf. */
function leafOf(o: Partial<Opening>) {
  const j = buildJoinery(floor(o));
  const g = solidJoinery({ white: j.geometries.white, dark: j.geometries.dark })!;
  const leaf = j.pieces.findIndex((p) => p.leaf);
  const tags = vertexTags(g)!;
  return {
    g,
    d: new Deformer(g, j.pieces, index),
    leaf: () => points(g, (i) => tags.piece[i] === leaf),
  };
}

const hidden = (y: number) => Math.abs(y - HIDDEN_Y) < 1e-6;

describe("moving parts", () => {
  it.each([
    { swing: "left", swingSide: "front" },
    { swing: "right", swingSide: "front" },
    { swing: "left", swingSide: "back" },
    { swing: "right", swingSide: "back" },
  ] as const)("closes a door into its opening ($swing, $swingSide)", (o) => {
    const { d, leaf } = leafOf(o);
    const reach = () => Math.max(...leaf().map((p) => Math.abs(p[2])));
    expect(reach()).toBeGreaterThan(0.8);
    d.apply({ open: () => 0 });
    // In the plane of the wall (with the handle standing out) and between the jambs.
    expect(reach()).toBeLessThan(0.2);
    const xs = leaf().map((p) => p[0]);
    expect(Math.min(...xs)).toBeGreaterThan(1.55);
    expect(Math.max(...xs)).toBeLessThan(2.45);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.8);
  });

  it("slides a sliding door shut and comes back exactly", () => {
    const { g, d, leaf } = leafOf({ type: "sliding_door", width: 2.4 });
    const rest = points(g);
    const right = () => Math.max(...leaf().map((p) => p[0]));
    expect(right()).toBeLessThan(2.5);
    d.apply({ open: () => 0 });
    expect(right()).toBeGreaterThan(3.1);
    d.apply({});
    expect(points(g)).toEqual(rest);
  });

  it("keeps the normals of a turned leaf at unit length", () => {
    const { g, d } = leafOf({});
    d.apply({ open: () => 0.4 });
    const n = g.getAttribute("normal");
    for (let i = 0; i < n.count; i++)
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
  });

  it("raises the walls from under the floor", () => {
    const g = buildWallsGeometry(floor({})).geometry;
    const d = new Deformer(g);
    d.apply({ rise: () => 0 });
    expect(points(g).every((p) => hidden(p[1]))).toBe(true);
    d.apply({ rise: () => 0.5 });
    expect(Math.max(...points(g).map((p) => p[1]))).toBeCloseTo(1.35, 5);
  });

  it("cuts one wall down, with the lintel and the head of its opening gone", () => {
    const f = floor({ type: "window", sill: 0.9, height: 1.2, swing: "none" });
    const g = buildWallsGeometry(f).geometry;
    const tags = vertexTags(g)!;
    const keep = (i: number) => (i === 0 ? 0 : 1);
    new Deformer(g).apply({ keep });
    const front = points(g, (i) => tags.piece[i] === 0).map((p) => p[1]);
    expect(Math.max(...front)).toBeCloseTo(LOW_WALL, 5);
    expect(front.some(hidden)).toBe(true);
    expect(Math.max(...points(g).map((p) => p[1]))).toBeCloseTo(2.7, 5);
    const j = buildJoinery(f);
    new Deformer(j.geometries.white, j.pieces, index).apply({ keep });
    expect(Math.max(...points(j.geometries.white).map((p) => p[1]))).toBeLessThan(LOW_WALL);
  });

  it("keeps the top of a sinking wall in one line, with the window going along", () => {
    const f = floor({ type: "window", sill: 0.9, height: 1.2, swing: "none" });
    const g = buildWallsGeometry(f).geometry;
    const tags = vertexTags(g)!;
    const atTop = points(g).flatMap((p, i) => (tags.piece[i] === 0 && p[1] > 2.69 ? [i] : []));
    const above = atTop.filter((i) => tags.base[i]! > 1);
    expect(above.length).toBeGreaterThan(0);
    const j = buildJoinery(f);
    const walls = new Deformer(g);
    const frame = new Deformer(j.geometries.white, j.pieces, index);
    for (const share of [0.95, 0.7, 0.4, 0.1, 0.02]) {
      const keep = (i: number) => (i === 0 ? share : 1);
      walls.apply({ keep });
      const now = points(g);
      for (const i of atTop) expect(now[i]![1]).toBeCloseTo(LOW_WALL + 1.8 * share, 4);
      // The window head stays right under the lintel.
      const ofLintel = now.filter((_, i) => tags.piece[i] === 0 && tags.base[i]! > 1);
      const lintel = Math.min(...ofLintel.map((p) => p[1]));
      frame.apply({ keep });
      expect(Math.max(...points(j.geometries.white).map((p) => p[1]))).toBeCloseTo(lintel, 4);
    }
    walls.apply({ keep: () => 1 });
    for (const i of atTop) expect(points(g)[i]![1]).toBeCloseTo(2.7, 5);
  });

  it("shows the cut face, not the facade, on the wall under a window", () => {
    const f = floor({ type: "window", sill: 0.9, height: 1.2, swing: "none" });
    const { geometry: g, materials } = buildWallsGeometry(f);
    new Deformer(g).apply({ keep: () => 0 });
    const cap = g.groups[materials.indexOf(WALL_CAP)]!;
    const normal = g.getAttribute("normal");
    const tops = points(g).flatMap((p, i) =>
      normal.getY(i) > 0.9 && p[1] > 0.5 ? [{ i, y: p[1] }] : [],
    );
    expect(tops.length).toBeGreaterThan(0);
    expect(tops.every((t) => t.i >= cap.start && t.i < cap.start + cap.count)).toBe(true);
    expect(Math.min(...tops.map((t) => t.y))).toBeGreaterThan(0.89);
  });

  it("opens a floor from the middle of the room without moving its pattern", () => {
    const g = buildRoomSurface([room], walls, 0, "up");
    const f = new FloorReveal(g, [{ x: 2, y: 1.5 }]);
    f.apply(() => 0);
    expect(points(g).every((p) => hidden(p[1]))).toBe(true);
    f.apply(() => 0.5);
    const uv = g.getAttribute("uv");
    points(g).forEach(([x, y, z], i) => {
      expect(y).toBe(0);
      expect(Math.abs(x - 2)).toBeLessThan(1);
      expect(uv.getX(i)).toBeCloseTo(x, 5);
      expect(uv.getY(i)).toBeCloseTo(-z, 5);
    });
  });
});
