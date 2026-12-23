import { distance, type Plan, type Vec2 } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import {
  addOpening,
  addWall,
  deleteOpening,
  deleteWall,
  emptyPlan,
  floorOf,
  moveOpening,
  moveVertex,
  moveWall,
  scalePlan,
  splitWall,
  updateOpening,
  updateRoom,
  updateWall,
  wallLength,
} from "./commands";

const v = (x: number, y: number): Vec2 => ({ x, y });

/** Rectangle of exterior walls drawn as a closed chain. */
function box(plan: Plan, w: number, h: number): Plan {
  const pts = [v(0, 0), v(w, 0), v(w, h), v(0, h)];
  let p = plan;
  for (let i = 0; i < 4; i++) p = addWall(p, pts[i]!, pts[(i + 1) % 4]!, "exterior").plan;
  return p;
}

/** The acceptance-test house: 8×6 exterior, one full-height interior wall, one T wall. */
function threeRooms(): Plan {
  let p = box(emptyPlan(), 8, 6);
  p = addWall(p, v(5, 0), v(5, 6), "interior").plan;
  p = addWall(p, v(5, 3), v(8, 3), "interior").plan;
  return p;
}

describe("editor commands", () => {
  it("a closed rectangle becomes one room", () => {
    const f = floorOf(box(emptyPlan(), 6, 4));
    expect(f.walls).toHaveLength(4);
    expect(f.rooms).toHaveLength(1);
    expect(f.rooms[0]!.name).toBe("Oda 1");
  });

  it("interior walls ending on wall bodies split them and make three rooms", () => {
    const f = floorOf(threeRooms());
    expect(f.rooms).toHaveLength(3);
    expect(new Set(f.rooms.map((r) => r.name)).size).toBe(3);
    // Exterior: top and bottom split at x = 5, right at y = 3 (7 pieces). Interior: the long
    // wall is split at the T (2) plus the short one.
    expect(f.walls.length).toBe(7 + 2 + 1);
  });

  it("keeps room names when walls are edited", () => {
    let p = threeRooms();
    const room = floorOf(p).rooms[0]!;
    p = updateRoom(p, room.id, { name: "Salon", type: "living" }).plan;
    p = moveVertex(p, v(5, 0), v(5.2, 0)).plan;
    expect(floorOf(p).rooms.find((r) => r.name === "Salon")?.type).toBe("living");
  });

  it("moving a shared corner moves every wall at it", () => {
    let p = box(emptyPlan(), 4, 4);
    p = moveVertex(p, v(4, 4), v(5, 4)).plan;
    const ends = floorOf(p).walls.flatMap((w) => [w.a, w.b]);
    expect(ends.filter((e) => distance(e, v(5, 4)) < 1e-9)).toHaveLength(2);
    expect(floorOf(p).rooms).toHaveLength(1);
  });

  it("moving a wall stretches its neighbours", () => {
    let p = box(emptyPlan(), 4, 4);
    const right = floorOf(p).walls.find((w) => w.a.x === 4 && w.b.x === 4)!;
    p = moveWall(p, right.id, v(1, 0)).plan;
    const xs = floorOf(p).walls.flatMap((w) => [w.a.x, w.b.x]);
    expect(Math.max(...xs)).toBeCloseTo(5);
    expect(floorOf(p).rooms).toHaveLength(1);
  });

  it("splits a wall and keeps both halves through later edits", () => {
    let p = box(emptyPlan(), 4, 4);
    const top = floorOf(p).walls.find((w) => w.a.y === 0 && w.b.y === 0)!;
    p = splitWall(p, top.id, v(1.5, 0.1)).plan;
    expect(floorOf(p).walls).toHaveLength(5);
    p = addWall(p, v(10, 10), v(11, 10)).plan;
    expect(floorOf(p).walls).toHaveLength(6);
  });

  it("deleting a wall removes its openings and opens the room", () => {
    let p = box(emptyPlan(), 4, 4);
    const top = floorOf(p).walls[0]!;
    p = addOpening(p, top.id, "door", 2)!.plan;
    expect(floorOf(p).openings).toHaveLength(1);
    const res = deleteWall(p, top.id);
    expect(floorOf(res.plan).openings).toHaveLength(0);
    expect(floorOf(res.plan).rooms).toHaveLength(0);
    expect(res.warnings.some((w) => w.includes("açıkta"))).toBe(true);
  });

  it("places doors and windows with defaults, clamped and without overlap", () => {
    let p = box(emptyPlan(), 4, 4);
    const w = floorOf(p).walls[0]!;
    p = addOpening(p, w.id, "window", 0)!.plan;
    const win = floorOf(p).openings[0]!;
    expect(win).toMatchObject({ type: "window", width: 1.2, height: 1.3, sill: 0.9 });
    expect(win.offset).toBeCloseTo(0.65); // pushed in from the wall end
    expect(addOpening(p, w.id, "door", 0.9)).toBeNull(); // would overlap the window
    p = addOpening(p, w.id, "door", 3)!.plan;
    const door = floorOf(p).openings.find((o) => o.type === "door")!;
    expect(door).toMatchObject({ width: 0.9, height: 2.1, sill: 0, swing: "left" });
    p = moveOpening(p, door.id, 100).plan;
    expect(floorOf(p).openings.find((o) => o.id === door.id)!.offset).toBeCloseTo(4 - 0.5);
    p = deleteOpening(p, door.id).plan;
    expect(floorOf(p).openings).toHaveLength(1);
  });

  it("rejects an opening wider than its wall", () => {
    let p = box(emptyPlan(), 4, 4);
    const w = floorOf(p).walls[0]!;
    p = addOpening(p, w.id, "door", 2)!.plan;
    const d = floorOf(p).openings[0]!;
    const res = updateOpening(p, d.id, { width: 5 });
    expect(res.warnings[0]).toMatch(/sığmıyor/);
    expect(floorOf(res.plan).openings[0]!.width).toBe(0.9);
  });

  it("sets a wall's length by moving its end point", () => {
    let p = addWall(emptyPlan(), v(0, 0), v(3, 0)).plan;
    const w = floorOf(p).walls[0]!;
    p = updateWall(p, w.id, { length: 4.25, thickness: 0.2 }).plan;
    const after = floorOf(p).walls[0]!;
    expect(wallLength(after)).toBeCloseTo(4.25);
    expect(after.thickness).toBe(0.2);
  });

  it("calibrates by scaling the plan", () => {
    let p = box(emptyPlan(), 2, 2);
    p = { ...p, source: { ...p.source, pixelsPerMeter: 100 } };
    floorOf(p).furniture = [
      {
        id: "bed",
        catalogId: "bed_double",
        position: { x: 1, y: 0, z: 0.8 },
        rotationY: 0,
        scale: 1,
        materialOverrides: {},
      },
    ];
    p = scalePlan(p, 2.5).plan;
    // Furniture recognised in the drawing stays where it was drawn, at its own size.
    expect(floorOf(p).furniture[0]).toMatchObject({ position: { x: 2.5, y: 0, z: 2 }, scale: 1 });
    expect(Math.max(...floorOf(p).walls.map(wallLength))).toBeCloseTo(5);
    expect(p.source.pixelsPerMeter).toBeCloseTo(40);
  });

  it("ignores walls shorter than 5 cm", () => {
    const p = emptyPlan();
    expect(addWall(p, v(0, 0), v(0.01, 0)).plan).toBe(p);
  });
});
