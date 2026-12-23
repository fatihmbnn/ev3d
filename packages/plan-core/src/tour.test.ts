import { describe, expect, it } from "vitest";
import { pointInPolygon } from "./geometry";
import type { Room } from "./schema";
import { opening, wall } from "./test-utils";
import { planTour, tourAt, viewDistance, TOUR_RATE, type Tour } from "./tour";

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const room = (id: string, type: Room["type"], polygon: Room["polygon"]): Room => ({
  id,
  name: id,
  type,
  polygon,
  floorMaterial: "x",
  wallMaterial: "x",
});

// Hall (0–8 × 0–1.5) with the front door on the left, bedroom and living room below it.
const floor = {
  walls: [
    wall("top", 0, 0, 8, 0),
    wall("right", 8, 0, 8, 6),
    wall("bottom", 8, 6, 0, 6),
    wall("left", 0, 6, 0, 0),
    wall("mid", 0, 1.5, 8, 1.5),
    wall("split", 3.5, 1.5, 3.5, 6),
  ],
  openings: [
    opening("front", "left", 5.2, 0.9, 2.1),
    opening("bed", "mid", 1.8, 0.9, 2.1),
    opening("liv", "mid", 6, 0.9, 2.1),
  ],
  rooms: [
    room("hall", "hall", rect(0, 0, 8, 1.5)),
    room("bed", "bedroom", rect(0, 1.5, 3.5, 6)),
    room("liv", "living", rect(3.5, 1.5, 8, 6)),
  ],
};
const table = rect(5.2, 3.2, 6.8, 4.2);
const tour = planTour(floor, { solid: [table] })!;
const frames = (t: Tour) =>
  Array.from({ length: t.frames.length / 3 }, (_, i) => ({
    x: t.frames[i * 3]!,
    y: t.frames[i * 3 + 1]!,
    yaw: t.frames[i * 3 + 2]!,
  }));

describe("planTour", () => {
  it("starts inside the front door, looking in, and ends in the living room", () => {
    const f = frames(tour);
    expect(Math.hypot(f[0]!.x - 0.65, f[0]!.y - 0.8)).toBeLessThan(0.15);
    expect(Math.abs(f[0]!.yaw + Math.PI / 2)).toBeLessThan(0.1);
    expect(tour.stops.map((s) => s.roomId)).toEqual(["bed", "liv"]);
    expect(pointInPolygon(f.at(-1)!, floor.rooms[2]!.polygon)).toBe(true);
    expect(tour.seconds).toBeGreaterThan(8);
    expect(tour.seconds).toBeLessThan(40);
  });

  it("never walks through walls or furniture", () => {
    for (const p of frames(tour)) {
      expect(pointInPolygon(p, table)).toBe(false);
      // The walls below the hall are crossed in the doorways only.
      if (Math.abs(p.y - 1.5) < 0.25)
        expect(Math.min(Math.abs(p.x - 1.8), Math.abs(p.x - 6))).toBeLessThan(0.3);
      if (p.y > 1.7) expect(Math.abs(p.x - 3.5)).toBeGreaterThan(0.25);
    }
  });

  it("moves and turns smoothly", () => {
    const f = frames(tour);
    let lastSpeed = 0;
    let lastSpin = 0;
    for (let i = 1; i < f.length; i++) {
      const speed = Math.hypot(f[i]!.x - f[i - 1]!.x, f[i]!.y - f[i - 1]!.y) * TOUR_RATE;
      const spin = (f[i]!.yaw - f[i - 1]!.yaw) * TOUR_RATE;
      expect(speed).toBeLessThan(1.4);
      expect(Math.abs(spin)).toBeLessThan(2);
      expect(Math.abs(speed - lastSpeed)).toBeLessThan(0.15);
      expect(Math.abs(spin - lastSpin)).toBeLessThan(0.6);
      lastSpeed = speed;
      lastSpin = spin;
    }
  });

  it("leaves out rooms nobody can get to", () => {
    const shut = { ...floor, openings: floor.openings.filter((o) => o.id !== "bed") };
    expect(planTour(shut, { solid: [] })!.stops.map((s) => s.roomId)).toEqual(["liv"]);
    expect(planTour({ ...floor, rooms: [] }, { solid: [] })).toBeNull();
  });

  it("can be read at any time", () => {
    const f = frames(tour);
    expect(tourAt(tour, 0).x).toBeCloseTo(f[0]!.x, 5);
    expect(tourAt(tour, 1e6).x).toBeCloseTo(f.at(-1)!.x, 5);
    const mid = tourAt(tour, 2.5 / TOUR_RATE);
    expect(mid.x).toBeCloseTo((f[2]!.x + f[3]!.x) / 2, 5);
  });
});

it("viewDistance measures to the edge of a room", () => {
  expect(viewDistance(rect(0, 0, 4, 3), { x: 1, y: 1 }, { x: 1, y: 0 })).toBeCloseTo(3, 9);
  expect(viewDistance(rect(0, 0, 4, 3), { x: 1, y: 1 }, { x: 0, y: -1 })).toBeCloseTo(1, 9);
});
