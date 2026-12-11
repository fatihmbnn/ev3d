import { readFileSync } from "node:fs";
import { normalizePlan, Plan, pointInPolygon } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { CAMERA_PRESETS, cameraPose, EYE_HEIGHT, isCameraPreset } from "./cameraPresets";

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
