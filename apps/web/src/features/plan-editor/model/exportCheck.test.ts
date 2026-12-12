import { describe, expect, it } from "vitest";
import { addWall, emptyPlan } from "./commands";
import { checkForExport } from "./exportCheck";

describe("checkForExport", () => {
  it("blocks an empty plan", () => {
    expect(checkForExport(emptyPlan()).blocked).toMatch(/duvar yok/);
  });

  it("warns about open walls and missing rooms", () => {
    const p = addWall(emptyPlan(), { x: 0, y: 0 }, { x: 3, y: 0 }).plan;
    const c = checkForExport(p);
    expect(c.blocked).toBeNull();
    expect(c.warnings.join(" ")).toMatch(/kapalı oda yok/);
    expect(c.warnings.join(" ")).toMatch(/2 duvar ucu açıkta/);
  });
});
