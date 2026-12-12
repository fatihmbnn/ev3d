import { describe, expect, it } from "vitest";
import { addOpening, addWall, emptyPlan, floorOf } from "./commands";
import { hitTest, nearestWall, openEnds } from "./hit";

describe("hitTest", () => {
  let p = emptyPlan();
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  for (let i = 0; i < 4; i++) p = addWall(p, pts[i]!, pts[(i + 1) % 4]!, "exterior").plan;
  const top = floorOf(p).walls.find((w) => w.a.y === 0 && w.b.y === 0)!;
  p = addOpening(p, top.id, "door", 2)!.plan;
  const floor = floorOf(p);

  it("finds corners, openings, walls and rooms by priority", () => {
    expect(hitTest({ x: 4.02, y: 0.01 }, floor, 0.05)?.kind).toBe("vertex");
    expect(hitTest({ x: 2.1, y: 0.05 }, floor, 0.05)?.kind).toBe("opening");
    expect(hitTest({ x: 3.4, y: 0.05 }, floor, 0.05)).toMatchObject({ kind: "wall" });
    expect(hitTest({ x: 2, y: 1.5 }, floor, 0.05)?.kind).toBe("room");
    expect(hitTest({ x: 9, y: 9 }, floor, 0.05)).toBeNull();
  });

  it("finds the nearest wall for placing an opening", () => {
    const n = nearestWall({ x: 1, y: 0.3 }, floor, 0.5)!;
    expect(n.offset).toBeCloseTo(1);
  });

  it("lists open wall ends", () => {
    expect(openEnds(floor)).toHaveLength(0);
    const q = addWall(p, { x: 10, y: 0 }, { x: 12, y: 0 }).plan;
    expect(openEnds(floorOf(q))).toHaveLength(2);
  });
});
