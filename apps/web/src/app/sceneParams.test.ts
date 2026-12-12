import { describe, expect, it } from "vitest";
import { parseSceneParams } from "./sceneParams";

describe("parseSceneParams", () => {
  it("reads time and quality", () => {
    expect(parseSceneParams("?time=13.5&quality=high")).toEqual({ time: 13.5, quality: "high" });
  });
  it("reads qa and stats flags", () => {
    expect(parseSceneParams("?sample=2+1&qa=1&stats=1")).toEqual({ qa: true, stats: true });
  });
  it("ignores invalid values", () => {
    expect(parseSceneParams("?time=25&quality=ultra")).toEqual({});
    expect(parseSceneParams("?time=abc")).toEqual({});
    expect(parseSceneParams("?time=")).toEqual({});
  });
});
