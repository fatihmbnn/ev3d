import { describe, expect, it } from "vitest";
import { parseRoute, routeSearch } from "./route";

describe("routes", () => {
  it("parses every screen", () => {
    expect(parseRoute("")).toEqual({ screen: "home" });
    expect(parseRoute("?sample=2+1&qa=1")).toEqual({
      screen: "viewer",
      source: "sample",
      sample: "2 1",
    });
    expect(parseRoute("?view=draft")).toEqual({ screen: "viewer", source: "draft" });
    expect(parseRoute("?edit")).toEqual({ screen: "editor", source: "draft" });
    expect(parseRoute("?edit=new")).toEqual({ screen: "editor", source: "new" });
    expect(parseRoute("?edit=sample")).toEqual({ screen: "editor", source: "sample" });
  });

  it("builds query strings and keeps unrelated parameters", () => {
    expect(routeSearch({ screen: "editor", source: "draft" }, "?sample=2+1&stats=1")).toBe(
      "?stats=1&edit",
    );
    expect(routeSearch({ screen: "viewer", source: "draft" }, "?edit")).toBe("?view=draft");
    expect(routeSearch({ screen: "viewer", source: "sample", sample: "2+1" })).toBe("?sample=2+1");
    expect(routeSearch({ screen: "home" }, "?edit=new")).toBe("");
  });
});
