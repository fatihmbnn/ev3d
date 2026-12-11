import { readFileSync } from "node:fs";
import { normalizePlan, Plan, pointInPolygon } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import {
  CAMERA_PRESETS,
  cameraPose,
  EYE_HEIGHT,
  isCameraPreset,
  MODE_FOV,
  topViewDistance,
  walkSpawn,
} from "./cameraPresets";

const raw = JSON.parse(
  readFileSync(new URL("../../../public/samples/daire-2-1.json", import.meta.url), "utf8"),
);
const floor = normalizePlan(Plan.parse(raw)).plan.floors[0]!;

describe("cameraPose", () => {
  it("has a pose for every preset", () => {
    for (const p of CAMERA_PRESETS) {
      expect(cameraPose(floor, p).position.every(Number.isFinite)).toBe(true);
    }
  });

  it("puts the eye-level cameras inside their room at 1.65 m", () => {
    for (const [preset, type] of [
      ["salon", "living"],
      ["mutfak", "kitchen"],
    ] as const) {
      const pose = cameraPose(floor, preset);
      const room = floor.rooms.find((r) => r.type === type)!;
      expect(pose.position[1]).toBe(EYE_HEIGHT);
      expect(pointInPolygon({ x: pose.position[0], y: pose.position[2] }, room.polygon)).toBe(true);
    }
  });

  it("looks at the house from the north-east in maket view", () => {
    const { position, target } = cameraPose(floor, "maket-kd");
    expect(position[0]).toBeGreaterThan(target[0]);
    expect(position[2]).toBeLessThan(target[2]);
  });

  it("validates preset names", () => {
    expect(isCameraPreset("salon")).toBe(true);
    expect(isCameraPreset("x")).toBe(false);
    expect(isCameraPreset(null)).toBe(false);
  });
});

describe("walkSpawn", () => {
  it("starts in the room the camera looks at, facing the camera direction", () => {
    const s = walkSpawn(floor, { x: 8.75, z: 7 }, { x: 0, z: -1 });
    const kitchen = floor.rooms.find((r) => r.type === "kitchen")!;
    expect(pointInPolygon({ x: s.x, y: s.z }, kitchen.polygon)).toBe(true);
    expect(s.yaw).toBeCloseTo(0, 9);
    expect(walkSpawn(floor, { x: 8.75, z: 7 }, { x: -1, z: 0 }).yaw).toBeCloseTo(Math.PI / 2, 9);
  });

  it("falls back to the living room when the target is outside", () => {
    const s = walkSpawn(floor, { x: -20, z: -20 }, { x: 0, z: -1 });
    const salon = floor.rooms.find((r) => r.type === "living")!;
    expect(pointInPolygon({ x: s.x, y: s.z }, salon.polygon)).toBe(true);
  });
});

describe("topViewDistance", () => {
  it("fits the 9 m plan depth in a narrow lens", () => {
    const d = topViewDistance(floor, MODE_FOV.top);
    // Visible half height at that distance covers half the plan depth (4.5 m) with margin.
    expect(d * Math.tan((MODE_FOV.top * Math.PI) / 360)).toBeGreaterThan(4.5);
  });
});
