import { describe, expect, it } from "vitest";
import { pickVideoType, videoBitrate, videoDpr } from "./videoFormat";

describe("video format", () => {
  it("prefers MP4 and falls back to WebM", () => {
    expect(pickVideoType(() => true)).toContain("mp4");
    expect(pickVideoType((t) => t.includes("webm"))).toBe("video/webm;codecs=vp9");
    expect(pickVideoType(() => false)).toBeNull();
  });

  it("aims at full HD without going below the current resolution", () => {
    expect(videoDpr(720, 1)).toBeCloseTo(1.5, 9);
    expect(videoDpr(1080, 1.5)).toBe(1.5);
    expect(videoDpr(300, 1)).toBe(2);
  });

  it("keeps the bit rate within reason", () => {
    expect(videoBitrate(1920 * 1080)).toBeGreaterThan(8e6);
    expect(videoBitrate(1920 * 1080)).toBeLessThan(14e6);
    expect(videoBitrate(100)).toBe(4e6);
    expect(videoBitrate(1e8)).toBe(20e6);
  });
});
