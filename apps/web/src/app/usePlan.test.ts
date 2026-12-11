import { describe, expect, it } from "vitest";
import { sampleFromUrl } from "./usePlan";

describe("sampleFromUrl", () => {
  it("accepts ?sample=2+1 even though + decodes to a space", () => {
    expect(sampleFromUrl("?sample=2+1")).toBe("/samples/daire-2-1.json");
    expect(sampleFromUrl("?sample=2%2B1")).toBe("/samples/daire-2-1.json");
  });

  it("falls back to the 2+1 sample", () => {
    expect(sampleFromUrl("")).toBe("/samples/daire-2-1.json");
    expect(sampleFromUrl("?sample=nope")).toBe("/samples/daire-2-1.json");
  });
});
