import { describe, expect, it } from "vitest";
import { addWall, emptyPlan } from "./commands";
import { loadDraft, saveDraft } from "./draft";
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

describe("draft storage", () => {
  it("round-trips a plan and ignores broken data", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    const p = addWall(emptyPlan("Taslak"), { x: 0, y: 0 }, { x: 3, y: 0 }).plan;
    expect(saveDraft(p, storage)).toBe(true);
    expect(loadDraft(storage)?.name).toBe("Taslak");
    mem.set("ev3d.draft.v1", "{bad");
    expect(loadDraft(storage)).toBeNull();
  });
});
