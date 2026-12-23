import type { Opening, Wall } from "@ev3d/plan-core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  approaching,
  canClose,
  doorEase,
  DoorKeeper,
  doorInSight,
  doorValue,
  listDoors,
  moveDoor,
  resetDoors,
  stepDoors,
} from "./doors";

const wall: Wall = {
  id: "w",
  a: { x: 0, y: 0 },
  b: { x: 6, y: 0 },
  thickness: 0.12,
  height: 2.7,
  kind: "interior",
};
const make = (o: Partial<Opening>) =>
  listDoors({
    walls: [wall],
    openings: [
      {
        id: "d",
        wallId: "w",
        type: "door",
        offset: 3,
        width: 0.9,
        height: 2.1,
        sill: 0,
        swing: "left",
        swingSide: "front",
        ...o,
      },
    ],
  })[0]!;
const door = make({});

describe("door layout", () => {
  it("lists doors only, with the gap that opens", () => {
    expect(make({ type: "window" })).toBeUndefined();
    expect(make({ type: "passage" })).toBeUndefined();
    expect(door.center).toEqual({ x: 3, y: 0 });
    expect(door.gap[1] - door.gap[0]).toBeCloseTo(0.83, 5);
    expect(door.fixed).toBeUndefined();
  });

  it("keeps the fixed glass of wide balcony and sliding doors, if one fits through the rest", () => {
    const balcony = make({ type: "balcony_door", width: 1.8 });
    expect(balcony.gap[1] - balcony.gap[0]).toBeCloseTo(0.9, 5);
    expect(balcony.fixed![0]).toBeCloseTo(balcony.gap[1], 5);
    const mirrored = make({ type: "balcony_door", width: 1.8, swing: "right" });
    expect(mirrored.fixed![1]).toBeCloseTo(mirrored.gap[0], 5);
    expect(make({ type: "sliding_door", width: 2 }).fixed).toBeDefined();
    expect(make({ type: "sliding_door", width: 1 }).fixed).toBeUndefined();
  });
});

describe("door motion", () => {
  beforeEach(resetDoors);

  it("eases from open to closed and stays there", () => {
    expect(doorValue("d")).toBe(1);
    moveDoor("d", 0);
    let last = 1;
    for (let t = 0; t < 2; t += 1 / 60) {
      stepDoors(1 / 60);
      expect(doorValue("d")).toBeLessThanOrEqual(last);
      expect(last - doorValue("d")).toBeLessThan(0.05);
      last = doorValue("d");
    }
    expect(last).toBe(0);
    expect(stepDoors(1 / 60)).toBe(false);
  });

  it("turns round smoothly in the middle of a movement", () => {
    moveDoor("d", 0);
    for (let i = 0; i < 25; i++) stepDoors(1 / 60);
    const half = doorValue("d");
    expect(half).toBeGreaterThan(0.05);
    expect(half).toBeLessThan(0.95);
    moveDoor("d", 1);
    expect(doorValue("d")).toBe(half);
    stepDoors(1 / 60);
    expect(doorValue("d") - half).toBeLessThan(0.01);
    for (let i = 0; i < 90; i++) stepDoors(1 / 60);
    expect(doorValue("d")).toBe(1);
  });

  it("starts and stops without a jerk", () => {
    expect(doorEase(0.02)).toBeLessThan(0.001);
    expect(1 - doorEase(0.98)).toBeLessThan(0.001);
  });
});

describe("doors and the walker", () => {
  const walk = (x: number, z: number, vx: number, vz: number) => ({ x, z, vx, vz });

  it("opens for someone walking up to it, from both sides", () => {
    expect(approaching(door, walk(3, -1.2, 0, 1.6))).toBe(true);
    expect(approaching(door, walk(3, 1.2, 0, -1.6))).toBe(true);
  });

  it("opens earlier on the side the leaf swings to", () => {
    expect(approaching(door, walk(3, 2, 0, -1.6))).toBe(true);
    expect(approaching(door, walk(3, -2, 0, 1.6))).toBe(false);
  });

  it("has the leaf past the walker before they reach it", () => {
    for (const speed of [1.6, 3.2]) {
      let z = 6;
      while (!approaching(door, walk(3, z, 0, -speed))) z -= 0.01;
      // Seconds until the walker's front is where the leaf sweeps the middle of the gap.
      const crossing = 0.95 * 0.6;
      expect(z - speed * crossing).toBeGreaterThan(0.45);
    }
  });

  it("stays shut for someone standing, leaving or walking past", () => {
    expect(approaching(door, walk(3, 1, 0, 0))).toBe(false);
    expect(approaching(door, walk(3, 1, 0, 1.6))).toBe(false);
    expect(approaching(door, walk(1.5, 0.6, 1.6, 0))).toBe(false);
    expect(approaching(door, walk(5, 1, 0, -1.6))).toBe(false);
  });

  it("gives way in time to somebody coming round a corner right in front of it", () => {
    /** Seconds until the leaf is half out of the way for a walker first seen at `z`. */
    const wait = (z: number) => {
      resetDoors();
      moveDoor("d", 0, "instant");
      const keeper = new DoorKeeper([door]);
      let t = 0;
      for (; doorValue("d") < 0.45 && t < 2; t += 1 / 180) {
        keeper.step({ ...walk(3, z, 0, -1.6), yaw: 0 });
        stepDoors(1 / 180);
      }
      return t;
    };
    // 0.31 m from the wall axis is where the body would touch the closed leaf.
    expect(wait(0.75)).toBeLessThan((0.75 - 0.31) / 1.6);
    // From further away it still opens gently, and in time as well.
    expect(wait(1.4)).toBeGreaterThan(0.35);
    expect(wait(1.4)).toBeLessThan((1.4 - 0.31) / 1.6);
  });

  it("does not close on anybody", () => {
    expect(canClose(door, { x: 3, z: 0 })).toBe(false);
    expect(canClose(door, { x: 3, z: 0.7 })).toBe(false);
    expect(canClose(door, { x: 3, z: 1.6 })).toBe(true);
    expect(canClose(door, { x: 3, z: -0.7 })).toBe(true);
  });

  it("offers the door in front of the eyes", () => {
    expect(doorInSight([door], { x: 3, z: 1.2 }, { x: 0, z: -1 })?.id).toBe("d");
    expect(doorInSight([door], { x: 3, z: 1.2 }, { x: 0, z: 1 })).toBeNull();
    expect(doorInSight([door], { x: 3, z: 3 }, { x: 0, z: -1 })).toBeNull();
  });
});
