// Accuracy report for real plan images (tests/fixtures/real/*.expected.json): imports each one
// in a real browser exactly as a user upload (CV + optional ONNX model + Tesseract + local VLM)
// and checks room names, net areas, finishes and opening tags against the plan's own labels.
// Needs `pnpm dev` (web + api) and, for the VLM channel, Ollama with a vision model.
// The images are private and not in git: copy one next to its expected.json to score it.
// Usage: node tools/fixtures/score_real.mjs [--model] [--no-vlm] [--json out.json]
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, "tests", "fixtures", "real");
const base = process.env.EV3D_URL ?? "http://localhost:5173";
const args = process.argv.slice(2);
const jsonIdx = args.indexOf("--json");
const fs = (p) => `/@fs/${p.replace(/\\/g, "/")}`;

const files = [];
for (const f of (await readdir(dir)).filter((f) => f.endsWith(".expected.json")).sort()) {
  const { file } = JSON.parse(await readFile(join(dir, f), "utf8"));
  if (existsSync(join(dir, file))) files.push(f);
  else console.error(`skipped: tests/fixtures/real/${file} is missing`);
}
if (!files.length) {
  // Keep the last report instead of overwriting it with an empty one.
  console.error("No image to score.");
  process.exit(1);
}
const browser = await chromium.launch({
  args: ["--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
await page.goto(base);
const lines = ["# Gerçek plan isabet raporu", ""];
let failed = 0;
for (const f of files) {
  const expected = JSON.parse(await readFile(join(dir, f), "utf8"));
  const r = await page.evaluate(
    async ({ url, file, core, useModel, useVlm }) => {
      const { importImageFile } = await import("/src/features/import/importImage.ts");
      const pc = await import(core);
      const blob = await (await fetch(url)).blob();
      const res = await importImageFile(new File([blob], file, { type: blob.type }), () => {}, {
        useModel,
        useVlm,
      });
      const floor = res.plan.floors[0];
      return {
        plan: res.plan,
        report: res.report,
        seconds: res.seconds,
        texts: res.texts,
        rooms: floor.rooms.map((r) => ({
          name: r.name,
          type: r.type,
          floorMaterial: r.floorMaterial,
          wallMaterial: r.wallMaterial,
          area: Math.abs(pc.polygonArea(pc.insetRoomPolygon(r.polygon, floor.walls))),
        })),
        openings: floor.openings.map((o) => ({ type: o.type, width: o.width, height: o.height })),
      };
    },
    {
      url: fs(join(dir, expected.file)),
      file: expected.file,
      core: fs(join(root, "packages", "plan-core", "src", "index.ts")),
      useModel: args.includes("--model"),
      useVlm: !args.includes("--no-vlm"),
    },
  );
  if (jsonIdx >= 0) await writeFile(args[jsonIdx + 1], JSON.stringify(r, null, 1));

  // Match expected rooms to imported ones: same name, closest area first.
  const free = r.rooms.map((x, i) => ({ ...x, i }));
  const rows = [];
  let ok = 0;
  for (const e of expected.rooms) {
    const cands = free.filter((x) => x.name.replace(/ \d+$/, "") === e.name);
    cands.sort(
      (a, b) => Math.abs(a.area - (e.area ?? a.area)) - Math.abs(b.area - (e.area ?? b.area)),
    );
    const m = cands[0];
    if (m) free.splice(free.indexOf(m), 1);
    const areaOk = !m
      ? false
      : e.area === undefined || Math.abs(m.area / e.area - 1) <= expected.tolerance.area;
    const floorOk = !!m && (!e.floorMaterial || m.floorMaterial === e.floorMaterial);
    const wallOk = !!m && (!e.wallMaterial || m.wallMaterial === e.wallMaterial);
    const pass = !!m && areaOk && floorOk && wallOk;
    if (pass) ok++;
    rows.push(
      `| ${e.label} | ${m ? m.name : "—"} | ${e.area ?? "—"} | ${m ? m.area.toFixed(2) : "—"} | ` +
        `${m ? m.floorMaterial : "—"}${floorOk ? "" : " ✗"} | ${pass ? "✅" : "❌"} |`,
    );
  }
  const doors = r.openings.filter((o) => /door$/.test(o.type)).length;
  const windows = r.openings.filter((o) => o.type === "window").length;
  if (ok < expected.rooms.length) failed++;
  lines.push(
    `## ${expected.file}`,
    "",
    `Odalar: **${ok}/${expected.rooms.length}** doğru (ad + net alan ±${expected.tolerance.area * 100}% + kaplama). ` +
      `Kapı ${doors}/${expected.openings.doors}, pencere ${windows}/${expected.openings.windows}. ` +
      `Ölçek kaynağı: ${r.report.scale.source}. Kanallar: ML ${r.report.ml}, OCR ${r.report.ocr}, VLM ${r.report.vlm ?? "off"}. ` +
      `Süre ${r.seconds.toFixed(1)} sn.`,
    "",
    "| Plandaki yazı | Bulunan oda | Alan (plan) | Alan (ölçülen) | Zemin | Sonuç |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    `Fazla odalar: ${free.map((x) => `${x.name} (${x.area.toFixed(1)} m²)`).join(", ") || "yok"}`,
    "",
  );
}
await browser.close();
const report = lines.join("\n");
await writeFile(join(dir, "RAPOR.md"), report);
console.log(report);
process.exitCode = failed ? 1 : 0;
