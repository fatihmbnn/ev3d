import { describe, expect, it } from "vitest";
import { lightingForTime, sunAngles, sunDirection, TIME_PRESETS, wrapHour } from "./sun";

describe("sun model", () => {
  it("rises in the east, culminates in the south, sets in the west", () => {
    expect(sunAngles(6).azimuth).toBeCloseTo(90);
    expect(sunAngles(12.5).azimuth).toBeCloseTo(180);
    expect(sunAngles(19).azimuth).toBeCloseTo(270);
    expect(sunAngles(12.5).elevation).toBeCloseTo(58);
    expect(sunAngles(9).elevation).toBeGreaterThan(20);
    expect(sunAngles(23).elevation).toBeLessThan(0);
    expect(sunAngles(3).elevation).toBeLessThan(0);
  });

  it("maps compass directions onto scene axes (north = −Z, east = +X)", () => {
    const north = sunDirection(0, 0);
    expect(north.z).toBeCloseTo(-1);
    const east = sunDirection(90, 0);
    expect(east.x).toBeCloseTo(1);
    const south = sunDirection(180, 0);
    expect(south.z).toBeCloseTo(1);
    const zenith = sunDirection(123, 90);
    expect(zenith.y).toBeCloseTo(1);
    expect(Math.hypot(east.x, east.y, east.z)).toBeCloseTo(1);
  });

  it("rotates with the plan's north angle", () => {
    // North rotated 90° clockwise: the southern sun now comes from the west (−X).
    const d = sunDirection(180, 0, 90);
    expect(d.x).toBeCloseTo(-1);
    expect(d.z).toBeCloseTo(0);
  });

  it("turns lamps on at night and dims the environment", () => {
    const noon = lightingForTime(13);
    const night = lightingForTime(22);
    expect(noon.lampsOn).toBe(false);
    expect(noon.sunIntensity).toBeGreaterThan(2);
    expect(night.lampsOn).toBe(true);
    expect(night.sunIntensity).toBe(0);
    expect(night.envIntensity).toBeLessThan(0.1);
    expect(night.sunDir.y).toBeGreaterThan(0); // the shadow camera never points up from below
  });

  it("gives warm low light in the evening with lamps dimmed in", () => {
    const evening = lightingForTime(18.5);
    expect(evening.elevation).toBeGreaterThan(0);
    expect(evening.elevation).toBeLessThan(10);
    expect(evening.lampsOn).toBe(true);
    expect(evening.lampLevel).toBe(0.5);
    expect(evening.sunColor).not.toBe(lightingForTime(13).sunColor);
  });

  it("has four presets and wraps hours", () => {
    expect(TIME_PRESETS.map((p) => p.label)).toEqual(["Sabah", "Öğle", "Akşam", "Gece"]);
    expect(wrapHour(25)).toBe(1);
    expect(wrapHour(-1)).toBe(23);
  });
});
