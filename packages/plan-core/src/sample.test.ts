import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildWallSolids, findRooms, polygonArea } from "./geometry";
import { normalizePlan } from "./normalize";
import { Plan } from "./schema";

const raw = JSON.parse(
  readFileSync(new URL("../../../apps/web/public/samples/daire-2-1.json", import.meta.url), "utf8"),
);

describe("sample 2+1 plan", () => {
  const { plan, warnings } = normalizePlan(Plan.parse(raw));
  const floor = plan.floors[0]!;

  it("normalizes without warnings", () => {
    expect(warnings).toEqual([]);
  });

  it("detects the six labelled rooms with the expected areas", () => {
    const areas = Object.fromEntries(
      floor.rooms.map((r) => [r.id, Math.round(polygonArea(r.polygon) * 100) / 100]),
    );
    expect(areas).toEqual({
      bed1: 14.4,
      bath: 9,
      bed2: 16.2,
      hall: 11.9,
      salon: 29.5,
      kitchen: 18,
    });
    expect(findRooms(floor.walls)).toHaveLength(6);
  });

  it("keeps every opening attached to a wall", () => {
    expect(floor.openings).toHaveLength(14);
    const ids = new Set(floor.walls.map((w) => w.id));
    for (const o of floor.openings) expect(ids.has(o.wallId)).toBe(true);
  });

  it("builds wall solids for every wall", () => {
    const solids = buildWallSolids(floor.walls, floor.openings);
    const walled = new Set(solids.map((s) => s.wall.id));
    expect(walled.size).toBe(floor.walls.length);
  });
});
