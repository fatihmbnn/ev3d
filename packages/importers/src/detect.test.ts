import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectFormat } from "./detect";

const root = join(__dirname, "..", "..", "..", "tests", "fixtures");
const head = (p: string) => new Uint8Array(readFileSync(p)).subarray(0, 1024);

describe("detectFormat", () => {
  for (const fmt of ["dxf", "dwg", "svg", "pdf", "ifc", "glb"]) {
    for (const f of readdirSync(join(root, "formats", fmt)).filter((n) => !n.endsWith(".json"))) {
      it(`${fmt}/${f}`, () =>
        expect(detectFormat(head(join(root, "formats", fmt, f)), f)).toBe(fmt));
    }
  }
  it("plan images", () => {
    const dir = join(root, "plans");
    const img = readdirSync(dir).find((n) => /\.(png|jpe?g)$/i.test(n))!;
    expect(detectFormat(head(join(dir, img)), img)).toBe("image");
  });
  it("rejects a renamed text file and accepts OBJ by content", () => {
    const enc = new TextEncoder();
    expect(detectFormat(enc.encode("merhaba dünya"), "plan.dwg")).toBeNull();
    expect(detectFormat(enc.encode("# obj\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"), "ev.obj")).toBe(
      "obj",
    );
  });
});
