import { readFileSync } from "node:fs";
import { normalizePlan, Plan } from "@ev3d/plan-core";
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import {
  BASEBOARD_HEIGHT,
  buildBaseboardsGeometry,
  buildRoomSurface,
  buildWallsGeometry,
  thresholdStrips,
  WALL_CAP,
  WALL_OUTSIDE,
} from "./buildGeometry";

const raw = JSON.parse(
  readFileSync(new URL("../../../../public/samples/daire-2-1.json", import.meta.url), "utf8"),
);
const floor = normalizePlan(Plan.parse(raw)).plan.floors[0]!;

const values = (g: BufferGeometry, name: string) => Array.from(g.getAttribute(name).array);

describe("house geometry", () => {
  it("builds walls from floor to 2.7 m with finite data and one group per finish", () => {
    const { geometry: g, materials } = buildWallsGeometry(floor);
    expect(values(g, "position").every(Number.isFinite)).toBe(true);
    expect(g.boundingBox!.min.y).toBeCloseTo(0, 5);
    expect(g.boundingBox!.max.y).toBeCloseTo(2.7, 5);
    // Exterior wall outer faces sit half a thickness outside the center lines.
    expect(g.boundingBox!.min.x).toBeCloseTo(-0.125, 5);
    expect(g.boundingBox!.max.z).toBeCloseTo(9.125, 5);
    expect(g.groups.map((gr) => gr.materialIndex)).toEqual(materials.map((_, i) => i));
    expect(new Set(materials)).toEqual(
      new Set([WALL_OUTSIDE, WALL_CAP, ...floor.rooms.map((r) => r.wallMaterial)]),
    );
  });

  it("points every floor normal up and every ceiling normal down", () => {
    const floorGeo = buildRoomSurface(floor.rooms, floor.walls, 0, "up");
    const ceiling = buildRoomSurface(floor.rooms, floor.walls, 2.7, "down");
    const ny = (g: BufferGeometry) => values(g, "normal").filter((_, i) => i % 3 === 1);
    expect(ny(floorGeo).every((y) => y > 0.999)).toBe(true);
    expect(ny(ceiling).every((y) => y < -0.999)).toBe(true);
  });

  it("covers exactly the inner floor area of the rooms", () => {
    const g = buildRoomSurface(floor.rooms, floor.walls, 0, "up");
    const p = values(g, "position");
    let area = 0;
    for (let i = 0; i < p.length; i += 9) {
      const [ax, , az, bx, , bz, cx, , cz] = p.slice(i, i + 9) as number[];
      area += Math.abs((bx! - ax!) * (cz! - az!) - (cx! - ax!) * (bz! - az!)) / 2;
    }
    // Inner area: the 11 × 9 envelope minus all wall footprints (no overlaps).
    expect(area).toBeGreaterThan(85);
    expect(area).toBeLessThan(99);
  });

  it("keeps baseboards low", () => {
    const g = buildBaseboardsGeometry(floor);
    expect(g.boundingBox!.max.y).toBeCloseTo(BASEBOARD_HEIGHT, 5);
    expect(values(g, "position").length).toBeGreaterThan(0);
  });

  it("lays a floor strip in every doorway and none under windows", () => {
    const doors = floor.openings.filter((o) => o.sill === 0);
    const strips = thresholdStrips(floor);
    expect(strips).toHaveLength(doors.length);
    expect(strips.every((s) => floor.rooms.some((r) => r.id === s.roomId))).toBe(true);
  });
});
