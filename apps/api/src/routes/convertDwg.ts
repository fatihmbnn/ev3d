import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..", "..");

/** dwg2dxf from DWG2DXF_PATH, else the LibreDWG copy set up by tools/dwg/README.md. */
export function dwg2dxfPath(env = process.env): string | null {
  if (env.DWG2DXF_PATH) return existsSync(env.DWG2DXF_PATH) ? env.DWG2DXF_PATH : null;
  const exe = process.platform === "win32" ? "dwg2dxf.exe" : "dwg2dxf";
  const local = join(repoRoot, "tools", "dwg", "libredwg", exe);
  return existsSync(local) ? local : null;
}

/** DWG files start with the version string "AC10xx" (AC1009 … AC1032). */
export const isDwg = (b: Uint8Array) =>
  b.length > 6 && /^AC10\d\d$/.test(String.fromCharCode(...b.subarray(0, 6)));

const TIMEOUT_MS = 60_000;

function run(exe: string, args: string[], cwd: string) {
  return new Promise<{ code: number | null; stderr: string }>((res) => {
    execFile(
      exe,
      args,
      { cwd, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        const code = err ? (typeof err.code === "number" ? err.code : null) : 0;
        res({ code, stderr: String(stderr) });
      },
    );
  });
}

export interface ConvertOptions {
  maxUploadMb?: number;
  /** Converter override (tests). */
  exe?: string | null;
}

/**
 * POST /api/convert-dwg (doc §4.4, §12): DWG bytes in the request body → DXF text. The file is
 * checked by its magic bytes, converted by LibreDWG's dwg2dxf in a temporary folder with a
 * 60 s timeout, and the folder is deleted afterwards whatever happens.
 */
export function convertDwgRoute(opt: ConvertOptions = {}) {
  const maxMb = opt.maxUploadMb ?? (Number(process.env.MAX_UPLOAD_MB) || 20);
  const r = new Hono();
  r.post(
    "/api/convert-dwg",
    bodyLimit({
      maxSize: maxMb * 1024 * 1024,
      onError: (c) => c.json({ error: `Dosya ${maxMb} MB sınırını aşıyor.` }, 413),
    }),
    async (c) => {
      const exe = opt.exe === undefined ? dwg2dxfPath() : opt.exe;
      if (!exe) {
        return c.json(
          {
            error:
              "Sunucuda DWG dönüştürücü (dwg2dxf) yok. DWG'yi DXF veya PDF olarak dışa aktarıp yükleyin.",
          },
          501,
        );
      }
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!isDwg(bytes)) return c.json({ error: "Dosya bir DWG değil." }, 415);
      const dir = await mkdtemp(join(tmpdir(), "ev3d-dwg-"));
      try {
        const input = join(dir, "in.dwg");
        const output = join(dir, "out.dxf");
        await writeFile(input, bytes);
        const res = await run(exe, ["-y", "-o", output, input], dir);
        if (!existsSync(output)) {
          const detail = res.code === null ? "zaman aşımı" : `çıkış kodu ${res.code}`;
          return c.json({ error: `DWG dönüştürülemedi (${detail}).` }, 422);
        }
        const dxf = await readFile(output, "utf8");
        return c.body(dxf, 200, { "content-type": "application/dxf; charset=utf-8" });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
  return r;
}
