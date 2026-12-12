import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { convertDwgRoute, dwg2dxfPath, isDwg } from "./convertDwg";

const dir = join(__dirname, "..", "..", "..", "..", "tests", "fixtures", "formats", "dwg");
const dwg = readFileSync(join(dir, "01-katmanli-2-1.dwg"));
const post = (app: ReturnType<typeof convertDwgRoute>, body: Uint8Array) =>
  app.request("/api/convert-dwg", {
    method: "POST",
    body,
    headers: { "content-type": "application/octet-stream" },
  });

describe("POST /api/convert-dwg", () => {
  it("recognises DWG by its magic bytes", () => {
    expect(isDwg(new Uint8Array(dwg))).toBe(true);
    expect(isDwg(new TextEncoder().encode("0\nSECTION\n"))).toBe(false);
  });

  it("rejects files that are not DWG", async () => {
    const res = await post(convertDwgRoute({ exe: "unused" }), new TextEncoder().encode("hello"));
    expect(res.status).toBe(415);
  });

  it("rejects files over the size limit", async () => {
    const res = await post(
      convertDwgRoute({ exe: "unused", maxUploadMb: 0.001 }),
      new Uint8Array(dwg),
    );
    expect(res.status).toBe(413);
  });

  it("explains how to continue when no converter is installed", async () => {
    const res = await post(convertDwgRoute({ exe: null }), new Uint8Array(dwg));
    expect(res.status).toBe(501);
    expect(((await res.json()) as { error: string }).error).toMatch(/DXF veya PDF/);
  });

  it.runIf(dwg2dxfPath() !== null)(
    "converts a DWG to DXF with LibreDWG",
    async () => {
      const res = await post(convertDwgRoute(), new Uint8Array(dwg));
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toMatch(/SECTION/);
      expect(text).toMatch(/A-WALL/);
    },
    60_000,
  );
});
