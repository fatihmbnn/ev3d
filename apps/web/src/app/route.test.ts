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
    expect(parseRoute("?edit=sample&sample=2+1-esyali")).toEqual({
      screen: "editor",
      source: "sample",
      sample: "2 1-esyali",
    });
    expect(parseRoute("?projects")).toEqual({ screen: "projects" });
  });

  it("carries the project id of draft screens", () => {
    expect(parseRoute("?view=draft&p=p1abc")).toEqual({
      screen: "viewer",
      source: "draft",
      project: "p1abc",
    });
    expect(parseRoute("?edit&p=p1abc")).toEqual({
      screen: "editor",
      source: "draft",
      project: "p1abc",
    });
    // "new" and "sample" create a project; an id next to them is ignored.
    expect(parseRoute("?edit=new&p=p1abc")).toEqual({ screen: "editor", source: "new" });
    expect(
      routeSearch({ screen: "viewer", source: "draft", project: "p1abc" }, "?edit&p=old"),
    ).toBe("?view=draft&p=p1abc");
    expect(routeSearch({ screen: "projects" }, "?view=draft&p=p1abc&time=9")).toBe(
      "?time=9&projects",
    );
    expect(routeSearch({ screen: "home" }, "?projects")).toBe("");
  });

  it("builds query strings and keeps unrelated parameters", () => {
    expect(routeSearch({ screen: "editor", source: "draft" }, "?sample=2+1&stats=1")).toBe(
      "?stats=1&edit",
    );
    expect(routeSearch({ screen: "viewer", source: "draft" }, "?edit")).toBe("?view=draft");
    expect(routeSearch({ screen: "viewer", source: "sample", sample: "2+1" })).toBe("?sample=2+1");
    expect(
      routeSearch({ screen: "editor", source: "sample", sample: "2+1-esyali" }, "?sample=2+1"),
    ).toBe("?edit=sample&sample=2+1-esyali");
    expect(routeSearch({ screen: "home" }, "?edit=new")).toBe("");
  });

  it("drops screenshot-only parameters when moving to another screen", () => {
    expect(routeSearch({ screen: "home" }, "?sample=2+1&cam=salon&qa=1&time=13")).toBe("?time=13");
    expect(routeSearch({ screen: "viewer", source: "draft" }, "?time=13&qa=1&edit")).toBe(
      "?time=13&view=draft",
    );
  });
});
