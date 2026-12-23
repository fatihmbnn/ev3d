import type { Floor, Opening, Room, Wall } from "@ev3d/plan-core";
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { buildJoinery, solidJoinery } from "./joinery";

const wall = (id: string, a: [number, number], b: [number, number], extra: Partial<Wall> = {}) =>
  ({
    id,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
    thickness: 0.2,
    height: 2.7,
    kind: "exterior",
    ...extra,
  }) as Wall;
const opening = (type: Opening["type"], extra: Partial<Opening> = {}): Opening => ({
  id: `o_${type}`,
  wallId: "w0",
  type,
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
  polygon: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ],
  floorMaterial: "parquet_oak",
  wallMaterial: "paint_white",
};
const floor = (
  openings: Opening[],
  extra: Wall[] = [],
): Pick<Floor, "walls" | "openings" | "rooms"> => ({
  walls: [
    wall("w0", [0, 0], [4, 0]),
    wall("w1", [4, 0], [4, 3]),
    wall("w2", [4, 3], [0, 3]),
    wall("w3", [0, 3], [0, 0]),
    ...extra,
  ],
  openings,
  rooms: [room],
});
const box = (g: BufferGeometry) => {
  g.computeBoundingBox();
  return g.boundingBox!;
};

describe("joinery", () => {
  it("opens the door leaf towards the drawn side, inside the opening's height", () => {
    // Wall w0 runs along +x: its front (+normal) is +y, into the room.
    const front = box(buildJoinery(floor([opening("door")])).geometries.dark);
    expect(front.max.z).toBeGreaterThan(0.8);
    expect(front.min.z).toBeGreaterThan(0);
    expect(front.max.y).toBeLessThanOrEqual(2.1);
    const back = box(buildJoinery(floor([opening("door", { swingSide: "back" })])).geometries.dark);
    expect(back.min.z).toBeLessThan(-0.8);
  });

  it("puts the leaf at the hinge end", () => {
    const leaf = (swing: "left" | "right") =>
      box(buildJoinery(floor([opening("door", { swing })])).geometries.dark);
    expect(leaf("left").max.x).toBeLessThan(1.9);
    expect(leaf("right").min.x).toBeGreaterThan(2.1);
  });

  it("fits a window between sill and head and glazes it", () => {
    const g = buildJoinery(
      floor([opening("window", { width: 1.6, height: 1.3, sill: 0.9, swing: "none" })]),
    ).geometries;
    const b = box(g.white);
    expect(b.min.y).toBeCloseTo(0.895, 3);
    expect(b.max.y).toBeCloseTo(2.2, 3);
    const glass = box(g.glass);
    expect(glass.max.x - glass.min.x).toBeGreaterThan(1.3);
    expect(glass.max.x - glass.min.x).toBeLessThan(1.6);
  });

  it("leaves a walkable gap in a sliding door", () => {
    const g = buildJoinery(floor([opening("sliding_door", { width: 2.4 })])).geometries.glass;
    const xs = Array.from(g.getAttribute("position").array).filter((_, i) => i % 3 === 0);
    // Glass covers the start of the opening only; the last third stays open.
    expect(Math.max(...xs)).toBeLessThan(2 + 1.2 - 0.7);
  });

  it("builds a railing with posts at free corners only and none for ordinary walls", () => {
    expect(buildJoinery(floor([])).empty).toBe(true);
    const rail = { kind: "railing", thickness: 0.06, height: 1.05 } as const;
    const g = buildJoinery(
      floor(
        [],
        [
          wall("r0", [0, 3], [0, 4.5], rail),
          wall("r1", [0, 4.5], [4, 4.5], rail),
          wall("r2", [4, 4.5], [4, 3], rail),
        ],
      ),
    );
    expect(g.empty).toBe(false);
    expect(box(g.geometries.dark).max.y).toBeCloseTo(1.05, 5);
    expect(box(g.geometries.glass).max.z).toBeCloseTo(4.506, 2);
  });

  it("paints all opaque joinery into one geometry", () => {
    const { white, dark } = buildJoinery(floor([opening("window")])).geometries;
    const g = solidJoinery({ white, dark })!;
    const n = white.getAttribute("position").count + dark.getAttribute("position").count;
    expect(g.getAttribute("position").count).toBe(n);
    expect(g.getAttribute("color").count).toBe(n);
    expect(g.groups).toHaveLength(0);
    expect(solidJoinery(buildJoinery(floor([])).geometries)).toBeNull();
  });
});
