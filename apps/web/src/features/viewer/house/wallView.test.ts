import { facades as outerWalls, type Wall } from "@ev3d/plan-core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  LOW_WALL,
  mountedKeep,
  resetWallView,
  setMounts,
  stepWallView,
  sunk,
  wallKeep,
  type WallView,
} from "./wallView";

const walls = ["n", "e", "s", "w", "in"].map((id) => ({ id, height: 2.7 }));
const facades = [
  { wall: 0, front: 0, middle: { x: 5, y: 0 }, outward: { x: 0, y: -1 } },
  { wall: 1, front: 1, middle: { x: 10, y: 4 }, outward: { x: 1, y: 0 } },
  { wall: 2, front: 2, middle: { x: 5, y: 8 }, outward: { x: 0, y: 1 } },
  { wall: 3, front: 3, middle: { x: 0, y: 4 }, outward: { x: -1, y: 0 } },
];
const look = (x: number, y: number, z: number, view: WallView = "front") => ({
  view,
  walls,
  facades,
  camera: { x, y, z },
});
const low = () => walls.filter((w) => wallKeep(w) < 1).map((w) => w.id);

describe("wall view", () => {
  beforeEach(resetWallView);

  it("lowers the outer walls that face the camera", () => {
    expect(stepWallView(look(18, 9, -6), Infinity)).toBe(true);
    expect(low()).toEqual(["n", "e"]);
    expect(sunk(2.7, wallKeep(walls[0]!))).toBeCloseTo(LOW_WALL, 9);
    expect(stepWallView(look(18, 9, -6), 0.1)).toBe(false);
    stepWallView(look(5, 9, 20), Infinity);
    expect(low()).toEqual(["s"]);
  });

  it("keeps all walls up from straight above and when switched off", () => {
    stepWallView(look(5, 30, 4), Infinity);
    expect(low()).toEqual([]);
    stepWallView(look(18, 9, -6, "full"), Infinity);
    expect(low()).toEqual([]);
  });

  it("cuts every wall but the railings on demand", () => {
    const input = look(5, 30, 4, "low");
    stepWallView({ ...input, walls: [...walls, { id: "r", kind: "railing" }] }, Infinity);
    expect(low()).toHaveLength(5);
    expect(wallKeep({ id: "r", height: 1 })).toBe(1);
  });

  it("moves gradually and does not flicker at the edge", () => {
    stepWallView(look(18, 9, -6), 0.1);
    expect(wallKeep(walls[0]!)).toBeLessThan(1);
    expect(wallKeep(walls[0]!)).toBeGreaterThan(0);
    stepWallView(look(18, 9, -6), Infinity);
    // East wall seen at a slant between the two limits: stays as it is, up or down.
    const edge = look(11, 9, -6);
    stepWallView(edge, Infinity);
    expect(low()).toContain("e");
    resetWallView();
    stepWallView(edge, Infinity);
    expect(low()).not.toContain("e");
  });

  it("hides what hangs on a lowered wall, but not the item being worked on", () => {
    setMounts(new Map([["clock", "n"]]), null);
    stepWallView(look(5, 9, -12), Infinity);
    expect(mountedKeep("clock")).toBe(0);
    expect(mountedKeep("sofa")).toBe(1);
    setMounts(new Map([["clock", "n"]]), "clock");
    stepWallView(look(5, 9, -12), Infinity);
    expect(mountedKeep("clock")).toBe(1);
    expect(low()).toEqual([]);
  });

  it("does not turn back when the camera trembles at the edge of going down", () => {
    stepWallView(look(12, 9, -6), 0.05);
    expect(low()).toContain("e");
    const began = wallKeep(walls[1]!);
    // Slightly back, between the two limits: the wall that has begun to go down goes on.
    stepWallView(look(11, 9, -6), 0.05);
    expect(wallKeep(walls[1]!)).toBeLessThan(began);
  });

  it("moves all walls of a front together on the whole way round the house", () => {
    const at = (x: number, y: number) => ({ x, y });
    const wall = (id: string, a: [number, number], b: [number, number], more: Partial<Wall> = {}) =>
      ({ id, a: at(...a), b: at(...b), thickness: 0.2, height: 2.7, ...more }) as Wall;
    // The east front is split where the inner wall meets it; the north front has a jog.
    const plan = [
      wall("n1", [0, 0], [6, 0]),
      wall("jog", [6, 0], [6, 0.3]),
      wall("n2", [6, 0.3], [12, 0.3]),
      wall("e1", [12, 0.3], [12, 2]),
      wall("e2", [12, 2], [12, 9]),
      wall("s", [12, 9], [0, 9]),
      wall("w", [0, 9], [0, 0]),
      wall("in", [0, 2], [12, 2]),
    ];
    const input = {
      view: "front" as const,
      walls: plan,
      facades: outerWalls({ walls: plan, rooms: [] }),
    };
    const keep = (id: string) => wallKeep(plan.find((w) => w.id === id)!);
    const seen = new Set<boolean>();
    for (let turn = 0; turn < 720; turn += 0.5) {
      const a = (turn * Math.PI) / 180;
      const camera = { x: 6 + 10 * Math.cos(a), y: 6, z: 4.5 + 10 * Math.sin(a) };
      stepWallView({ ...input, camera }, 1 / 60);
      expect(keep("e1")).toBe(keep("e2"));
      expect(keep("n1")).toBe(keep("n2"));
      seen.add(keep("e1") < 1);
    }
    expect(seen.size).toBe(2);
  });
});
