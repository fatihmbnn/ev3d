import { readFileSync } from "node:fs";
import { normalizePlan, Plan, pointInPolygon } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { roomLamps } from "./lamps";

const sample = normalizePlan(
  Plan.parse(
    JSON.parse(
      readFileSync(new URL("../../../../public/samples/daire-2-1.json", import.meta.url), "utf8"),
    ),
  ),
).plan;

describe("roomLamps", () => {
  const rooms = sample.floors[0]!.rooms;
  const lamps = roomLamps(rooms, 2.7);

  it("puts one lamp under the ceiling inside every room, L-shaped salon included", () => {
    expect(lamps).toHaveLength(rooms.length);
    for (const lamp of lamps) {
      const room = rooms.find((r) => r.id === lamp.roomId)!;
      expect(pointInPolygon({ x: lamp.x, y: lamp.z }, room.polygon)).toBe(true);
      expect(lamp.y).toBeCloseTo(2.58);
    }
  });

  it("scales brightness with room area within limits", () => {
    const byId = Object.fromEntries(lamps.map((l) => [l.roomId, l]));
    const salon = rooms.find((r) => r.type === "living")!;
    const bath = rooms.find((r) => r.type === "bathroom")!;
    expect(byId[salon.id]!.candela).toBeGreaterThan(byId[bath.id]!.candela);
    for (const l of lamps) {
      expect(l.candela).toBeGreaterThanOrEqual(600 / (4 * Math.PI) - 1e-9);
      expect(l.candela).toBeLessThanOrEqual(3000 / (4 * Math.PI) + 1e-9);
    }
  });
});
