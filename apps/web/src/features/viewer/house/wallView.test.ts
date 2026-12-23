import { beforeEach, describe, expect, it } from "vitest";
import {
  LOW_WALL,
  mountedScale,
  resetWallView,
  setMounts,
  stepWallView,
  wallCut,
  type WallView,
} from "./wallView";

const walls = ["n", "e", "s", "w", "in"].map((id) => ({ id, height: 2.7 }));
const facades = [
  { wall: 0, middle: { x: 5, y: 0 }, outward: { x: 0, y: -1 } },
  { wall: 1, middle: { x: 10, y: 4 }, outward: { x: 1, y: 0 } },
  { wall: 2, middle: { x: 5, y: 8 }, outward: { x: 0, y: 1 } },
  { wall: 3, middle: { x: 0, y: 4 }, outward: { x: -1, y: 0 } },
];
const look = (x: number, y: number, z: number, view: WallView = "front") => ({
  view,
  walls,
  facades,
  camera: { x, y, z },
});
const low = () => walls.filter((w) => wallCut(w) < 2.7).map((w) => w.id);

describe("wall view", () => {
  beforeEach(resetWallView);

  it("lowers the outer walls that face the camera", () => {
    expect(stepWallView(look(18, 9, -6), Infinity)).toBe(true);
    expect(low()).toEqual(["n", "e"]);
    expect(wallCut(walls[0]!)).toBeCloseTo(LOW_WALL, 9);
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
    expect(wallCut({ id: "r", height: 1 })).toBe(Infinity);
  });

  it("moves gradually and does not flicker at the edge", () => {
    stepWallView(look(18, 9, -6), 0.1);
    const h = wallCut(walls[0]!);
    expect(h).toBeLessThan(2.7);
    expect(h).toBeGreaterThan(LOW_WALL);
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
    expect(mountedScale("clock")).toBe(0);
    expect(mountedScale("sofa")).toBe(1);
    setMounts(new Map([["clock", "n"]]), "clock");
    stepWallView(look(5, 9, -12), Infinity);
    expect(mountedScale("clock")).toBe(1);
    expect(low()).toEqual([]);
  });
});
