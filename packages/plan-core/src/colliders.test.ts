import { describe, expect, it } from "vitest";
import { boxContains, wallColliderBoxes } from "./colliders";
import { opening, wall } from "./test-utils";

const inside = (boxes: ReturnType<typeof wallColliderBoxes>, x: number, y: number, z: number) =>
  boxes.some((b) => boxContains(b, { x, y, z }));

describe("wallColliderBoxes", () => {
  it("covers a plain wall and nothing beside it", () => {
    const boxes = wallColliderBoxes([wall("a", 0, 0, 4, 0)], []);
    expect(boxes).toHaveLength(1);
    expect(inside(boxes, 2, 1, 0)).toBe(true);
    expect(inside(boxes, 2, 1, 0.09)).toBe(true);
    expect(inside(boxes, 2, 1, 0.11)).toBe(false);
    expect(inside(boxes, 2, 2.8, 0)).toBe(false);
  });

  it("is oriented along diagonal and vertical walls", () => {
    const v = wallColliderBoxes([wall("v", 0, 0, 0, 3)], []);
    expect(inside(v, 0, 1, 2.9)).toBe(true);
    expect(inside(v, 0.2, 1, 1.5)).toBe(false);
    const d = wallColliderBoxes([wall("d", 0, 0, 3, 3)], []);
    expect(inside(d, 1.5, 1, 1.5)).toBe(true);
    expect(inside(d, 1.5, 1, 1.8)).toBe(false);
  });

  it("leaves a door open below the lintel and closes the window below the sill", () => {
    const boxes = wallColliderBoxes(
      [wall("a", 0, 0, 6, 0)],
      [opening("d", "a", 1.5, 0.9, 2.1), opening("w", "a", 4.5, 1.2, 1.3, 0.9)],
    );
    expect(inside(boxes, 1.5, 1, 0)).toBe(false); // through the door
    expect(inside(boxes, 1.5, 2.4, 0)).toBe(true); // lintel
    expect(inside(boxes, 4.5, 0.5, 0)).toBe(true); // window sill
    expect(inside(boxes, 4.5, 1.5, 0)).toBe(false); // window glass area
    expect(inside(boxes, 3, 1, 0)).toBe(true); // jamb between them
  });
});
