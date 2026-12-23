import { type Floor } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { buildCamera, buildTimeline, easeOutBack, type TimelineItem } from "./timeline";

const room = (id: string, x: number) => ({
  id,
  name: id,
  type: "living" as const,
  polygon: [
    { x, y: 0 },
    { x: x + 4, y: 0 },
    { x: x + 4, y: 3 },
    { x, y: 3 },
  ],
  floorMaterial: "parquet_oak",
  wallMaterial: "paint_white",
});
const floor = {
  walls: [],
  openings: [],
  furniture: [],
  rooms: [room("a", 0), room("b", 4)],
} as unknown as Floor;
const item = (
  id: string,
  roomId: string,
  area: number,
  placement: TimelineItem["placement"] = "floor",
): TimelineItem => ({
  item: { id, roomId, position: { x: roomId === "a" ? 1 : 5, y: 0, z: 1 } },
  placement,
  area,
});
const items = [
  item("lamp", "a", 0.1, "on_surface"),
  item("bed", "b", 3),
  item("chair", "a", 0.3),
  item("sofa", "a", 2),
];
const line = buildTimeline(floor, items);
/** First moment something is visible. */
const begins = (f: (t: number) => number) => {
  for (let t = 0; t < line.total; t += 0.01) if (f(t) > 0) return t;
  return Infinity;
};

describe("build-up timeline", () => {
  it("shows the drawing first: everything is hidden at the start and in place at the end", () => {
    const parts = [
      (t: number) => line.rise(t, 0, 0),
      (t: number) => line.rise(t, 8, 3),
      (t: number) => line.room(t, "b"),
      (t: number) => line.piece(t, 8, 3),
      ...items.map((i) => (t: number) => line.item(t, i.item.id)),
    ];
    for (const p of parts) {
      expect(p(0)).toBe(0);
      expect(p(1)).toBe(0);
      expect(p(line.total)).toBe(1);
    }
  });

  it("raises floors, then walls, then joinery, then furniture, across the house", () => {
    const at = {
      floor: begins((t) => line.room(t, "a")),
      wall: begins((t) => line.rise(t, 0, 0)),
      door: begins((t) => line.piece(t, 0, 0)),
      sofa: begins((t) => line.item(t, "sofa")),
    };
    expect(at.floor).toBeLessThan(at.wall);
    expect(at.wall).toBeLessThan(at.door);
    expect(at.door).toBeLessThan(at.sofa);
    expect(begins((t) => line.rise(t, 8, 3))).toBeGreaterThan(at.wall + 1);
    // No door appears in a wall that is still rising beside it.
    for (const [x, z] of [
      [0, 0],
      [4, 1.5],
      [8, 3],
    ] as const)
      expect(
        line.rise(
          begins((t) => line.piece(t, x, z)),
          x,
          z,
        ),
      ).toBeGreaterThan(0.9);
  });

  it("furnishes room by room, big pieces first, items on tables last", () => {
    const order = ["sofa", "chair", "lamp", "bed"].map((id) => begins((t) => line.item(t, id)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("keeps the length watchable for an empty and for a full house", () => {
    const many = Array.from({ length: 200 }, (_, i) => item(`i${i}`, "a", 1));
    expect(buildTimeline(floor, []).total).toBeGreaterThan(4);
    expect(buildTimeline(floor, many).total).toBeLessThan(14);
  });

  it("overshoots a little and lands exactly", () => {
    expect(easeOutBack(0)).toBe(0);
    expect(easeOutBack(0.7)).toBeGreaterThan(1);
    expect(easeOutBack(0.7)).toBeLessThan(1.15);
    expect(easeOutBack(1)).toBe(1);
  });
});

describe("build-up camera", () => {
  const final = { position: [10, 12, -4], target: [4, 0, 3] } as const;
  const pose = { position: [...final.position], target: [...final.target] } as {
    position: [number, number, number];
    target: [number, number, number];
  };
  it("starts above the drawing and ends exactly in the final view", () => {
    const start = buildCamera(0, pose);
    const flat = Math.hypot(start.position[0] - 4, start.position[2] - 3);
    expect(start.position[1]).toBeGreaterThan(flat * 4);
    buildCamera(1, pose).position.forEach((v, i) => expect(v).toBeCloseTo(final.position[i]!, 6));
  });
});
