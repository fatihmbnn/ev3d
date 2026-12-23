import { describe, expect, it } from "vitest";
import {
  defaultQuality,
  fpsBounds,
  isQualityLevel,
  QUALITY_PROFILES,
  stepDown,
  walkingProfile,
} from "./qualityProfiles";

describe("quality profiles", () => {
  it("match the doc §8.5 table", () => {
    expect(QUALITY_PROFILES.low).toMatchObject({
      dpr: 1,
      shadowMapSize: 1024,
      bloom: false,
      hdri: "1k",
    });
    expect(QUALITY_PROFILES.low.ao.halfRes).toBe(true);
    expect(QUALITY_PROFILES.medium).toMatchObject({
      dpr: 1.5,
      shadowMapSize: 2048,
      bloom: true,
      hdri: "1k",
    });
    expect(QUALITY_PROFILES.high).toMatchObject({
      dpr: 2,
      shadowMapSize: 4096,
      bloom: true,
      hdri: "2k",
    });
  });

  it("draws lighter while walking on medium only", () => {
    const { low, medium, high } = QUALITY_PROFILES;
    expect(walkingProfile(medium)).toMatchObject({ level: "medium", msaa: 0, bloom: true });
    expect(walkingProfile(medium).ao).toEqual({ ...medium.ao, halfRes: true });
    expect(medium).toMatchObject({ msaa: 4, ao: { halfRes: false } });
    expect(walkingProfile(low)).toBe(low);
    expect(walkingProfile(high)).toBe(high);
  });

  it("steps down one level and stops at low", () => {
    expect(stepDown("high")).toBe("medium");
    expect(stepDown("medium")).toBe("low");
    expect(stepDown("low")).toBe("low");
  });

  it("starts low on touch devices and medium on desktop", () => {
    expect(defaultQuality(true)).toBe("low");
    expect(defaultQuality(false)).toBe("medium");
  });

  it("declines below 45 FPS with a margin under the refresh rate", () => {
    expect(fpsBounds(60)).toEqual([45, 58]);
    expect(fpsBounds(144)).toEqual([45, 118]);
    expect(fpsBounds(30)).toEqual([45, 55]);
  });

  it("validates level strings", () => {
    expect(isQualityLevel("medium")).toBe(true);
    expect(isQualityLevel("ultra")).toBe(false);
  });
});
