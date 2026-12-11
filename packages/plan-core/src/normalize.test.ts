import { describe, expect, it } from "vitest";
import { attachOpenings, normalizePlan, normalizeWalls } from "./normalize";
import { Plan, type PlanInput } from "./schema";
import { opening, wall } from "./test-utils";

describe("normalizeWalls", () => {
  it("snaps nearly horizontal walls onto the axis", () => {
    const [w] = normalizeWalls([wall("a", 0, 0, 4, 0.1)]);
    expect(w!.a.y).toBeCloseTo(0.05, 9);
    expect(w!.b.y).toBeCloseTo(0.05, 9);
  });

  it("leaves diagonal walls alone", () => {
    const [w] = normalizeWalls([wall("a", 0, 0, 3, 3)]);
    expect(w!.b).toEqual({ x: 3, y: 3 });
  });

  it("welds end points within 5 cm while keeping walls axis-aligned", () => {
    const walls = normalizeWalls([wall("h", 0, 0, 4, 0), wall("v", 4.03, 0.02, 4.03, 3)]);
    const h = walls.find((w) => w.id === "h")!;
    const v = walls.find((w) => w.id === "v")!;
    expect(h.b).toEqual({ x: 4.03, y: 0 });
    expect(v.a).toEqual({ x: 4.03, y: 0 });
  });

  it("snaps a stem that stops short onto the wall and splits it (T)", () => {
    const walls = normalizeWalls([wall("t", 0, 0, 4, 0), wall("s", 2, 0.04, 2, 3)]);
    expect(walls).toHaveLength(3);
    expect(walls.find((w) => w.id === "s")!.a).toEqual({ x: 2, y: 0 });
    expect(walls.filter((w) => w.id.startsWith("t")).map((w) => w.b.x)).toEqual([2, 4]);
  });

  it("splits crossing walls into four (+)", () => {
    const walls = normalizeWalls([wall("h", -2, 0, 2, 0), wall("v", 0, -2, 0, 2)]);
    expect(walls.map((w) => w.id).sort()).toEqual(["h", "h_2", "v", "v_2"]);
  });

  it("merges overlapping collinear walls", () => {
    const walls = normalizeWalls([wall("a", 0, 0, 3, 0, 0.1), wall("b", 2, 0, 5, 0, 0.2)]);
    expect(walls).toHaveLength(1);
    expect(walls[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, thickness: 0.2 });
  });

  it("does not merge collinear walls that only touch", () => {
    expect(normalizeWalls([wall("a", 0, 0, 3, 0), wall("b", 3, 0, 5, 0)])).toHaveLength(2);
  });

  it("drops tiny walls", () => {
    expect(normalizeWalls([wall("a", 0, 0, 0.01, 0)])).toHaveLength(0);
  });
});

describe("attachOpenings", () => {
  it("moves an opening onto the split piece that contains it", () => {
    const original = [wall("t", 0, 0, 4, 0), wall("s", 2, 0, 2, 3)];
    const walls = normalizeWalls(original);
    const { openings, dropped } = attachOpenings([opening("d", "t", 3, 0.9, 2.1)], original, walls);
    expect(dropped).toHaveLength(0);
    expect(openings[0]).toMatchObject({ wallId: "t_2", offset: 1 });
  });

  it("drops openings that point to a missing wall", () => {
    const walls = [wall("a", 0, 0, 4, 0)];
    expect(attachOpenings([opening("d", "x", 1, 0.9, 2.1)], walls, walls).dropped).toHaveLength(1);
  });
});

describe("normalizePlan", () => {
  const input: PlanInput = {
    version: 1,
    id: "p",
    name: "Test",
    source: { format: "manual", fileName: "test.json" },
    floors: [
      {
        id: "f",
        name: "Zemin Kat",
        walls: [
          wall("n", 0, 0, 6, 0),
          wall("e", 6, 0, 6, 4),
          wall("s", 6, 4, 0, 4),
          wall("w", 0, 4, 0, 0),
          wall("m", 3, 0, 3, 4, 0.1),
        ],
        openings: [opening("d", "m", 2, 0.9, 2.1)],
        rooms: [
          {
            id: "salon",
            name: "Salon",
            type: "living",
            polygon: [
              { x: 0, y: 0 },
              { x: 3, y: 0 },
              { x: 3, y: 4 },
              { x: 0, y: 4 },
            ],
          },
        ],
        furniture: [],
      },
    ],
    settings: {},
  };

  it("parses defaults and keeps room labels on detected rooms", () => {
    const { plan, warnings } = normalizePlan(Plan.parse(input));
    const floor = plan.floors[0]!;
    expect(plan.settings.defaultWallHeight).toBe(2.7);
    expect(floor.rooms).toHaveLength(2);
    expect(floor.rooms.find((r) => r.id === "salon")!.floorMaterial).toBe("parquet_oak");
    expect(floor.rooms.some((r) => r.name === "Oda 1")).toBe(true);
    expect(floor.openings[0]!.wallId).toBe("m");
    expect(warnings).toEqual([]);
  });

  it("warns about open wall ends and unclosed rooms", () => {
    const parsed = Plan.parse(input);
    parsed.floors[0]!.walls = parsed.floors[0]!.walls.filter((w) => w.id !== "w");
    const { warnings } = normalizePlan(parsed);
    expect(warnings.some((w) => w.includes("duvar ucu"))).toBe(true);
    expect(warnings.some((w) => w.includes("kapanmıyor"))).toBe(true);
  });
});
