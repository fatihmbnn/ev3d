// Full image-import accuracy report (classic CV + ONNX wall model + Tesseract OCR), run in a
// real browser against the dev server, exactly as a user upload. Needs `pnpm dev` running.
// Usage: node tools/fixtures/score_browser.mjs [--no-model] [--vlm] [--out tests/fixtures/plans/RAPOR.md]
//        [--only 11-esyali,12-] [--save-texts]   (a partial run prints its scores, no report)
import { chromium } from "@playwright/test";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, "tests", "fixtures", "plans");
const base = process.env.EV3D_URL ?? "http://localhost:5173";
const args = process.argv.slice(2);
const useModel = !args.includes("--no-model");
// The local VLM (Ollama) is opt-in here: synthetic plans are read by Tesseract alone.
const useVlm = args.includes("--vlm");
const outIdx = args.indexOf("--out");
const out = outIdx >= 0 ? args[outIdx + 1] : join(dir, "RAPOR.md");
const fs = (p) => `/@fs/${p.replace(/\\/g, "/")}`;

const onlyIdx = args.indexOf("--only");
const only = onlyIdx >= 0 ? args[onlyIdx + 1].split(",") : null;
/** What Tesseract read goes to <name>.ocr.json, for the unit tests (they have no OCR). */
const saveTexts = args.includes("--save-texts");

const files = (await readdir(dir))
  .filter((f) => f.endsWith(".expected.json") && (!only || only.some((o) => f.startsWith(o))))
  .sort();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(base);
const rows = [];
for (const f of files) {
  const expected = JSON.parse(await readFile(join(dir, f), "utf8"));
  const r = await page.evaluate(
    async ({ expected, url, score, useModel, useVlm }) => {
      const { importImageFile } = await import("/src/features/import/importImage.ts");
      const { scorePlan, scoreFurniture } = await import(score);
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], expected.file, { type: blob.type });
      const res = await importImageFile(file, () => {}, { useModel, useVlm });
      return {
        s: scorePlan(expected.plan, res.plan.floors[0]),
        f: scoreFurniture(expected.plan, res.plan.floors[0], res.report.items ?? []),
        texts: res.texts,
        report: res.report,
        seconds: res.seconds,
        names: res.plan.floors[0].rooms.map((r) => r.name),
      };
    },
    {
      expected,
      url: fs(join(dir, expected.file)),
      score: fs(join(root, "packages", "importers", "src", "score.ts")),
      useModel,
      useVlm,
    },
  );
  rows.push({
    name: f.replace(".expected.json", ""),
    variant: expected.variant,
    clean: expected.clean,
    ...r,
  });
  const s = r.s;
  if (saveTexts)
    await writeFile(
      join(dir, f.replace(".expected.json", ".ocr.json")),
      JSON.stringify(r.texts, null, 2) + "\n",
    );
  console.log(
    `${f.padEnd(34)} duvar ${s.walls.correct}/${s.walls.expected} (+${s.walls.extra}) ` +
      `açıklık ${s.openings.found}/${s.openings.expected} oda ${s.rooms.found}/${s.rooms.expected} ` +
      `isim ${s.rooms.namesCorrect}/${s.rooms.expected} ölçek ${s.scaleErrorPct.toFixed(1)}% (${r.report.scale.source}) ` +
      `ml ${r.report.ml} ocr ${r.report.ocr} ${r.seconds.toFixed(1)} sn` +
      (r.f.expected
        ? `\n${" ".repeat(35)}eşya ${r.f.found}/${r.f.expected} (+${r.f.extra.length})`
        : ""),
  );
  if (only) {
    if (r.f.missing.length) console.log("  eksik:", r.f.missing.join(", "));
    if (r.f.extra.length) console.log("  fazla:", r.f.extra.join(", "));
  }
}
await browser.close();
if (only) process.exit(0);

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const clean = rows.filter((r) => r.clean);
const cleanCorrect = clean.reduce((n, r) => n + r.s.walls.correct, 0);
const cleanTotal = clean.reduce((n, r) => n + r.s.walls.expected, 0);
const lines = [
  "# Resim içe aktarma isabet raporu",
  "",
  `Üretildi: ${new Date().toISOString().slice(0, 10)} · \`node tools/fixtures/score_browser.mjs${useModel ? "" : " --no-model"}\``,
  "",
  `Kanallar: klasik CV + ${useModel ? "ONNX duvar modeli" : "(model kapalı)"} + Tesseract OCR (tur+eng), tamamı tarayıcıda yerel.`,
  "",
  "| Plan | Tür | Duvar doğru | Fazla duvar | Kapı/pencere | Tür doğru | Oda | Oda adı | Eşya | Fazla eşya | Ölçek hatası | Ölçek kaynağı | ML | Süre |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows.map(
    (r) =>
      `| ${r.name} | ${r.variant} | ${r.s.walls.correct}/${r.s.walls.expected} | ${r.s.walls.extra} | ` +
      `${r.s.openings.found}/${r.s.openings.expected} | ${r.s.openings.typeCorrect} | ${r.s.rooms.found}/${r.s.rooms.expected} | ` +
      `${r.s.rooms.namesCorrect}/${r.s.rooms.expected} | ${r.f.expected ? `${r.f.found}/${r.f.expected} | ${r.f.extra.length}` : "- | -"} | ${r.s.scaleErrorPct.toFixed(1)}% | ${r.report.scale.source} | ${r.report.ml} | ${r.seconds.toFixed(1)} sn |`,
  ),
  "",
  `**Temiz planlarda duvar isabeti:** ${cleanCorrect}/${cleanTotal} (${pct(cleanCorrect, cleanTotal)}), kabul eşiği %90.`,
  "",
  'Duvar "doğru": gerçek duvarın kapı/pencere dışı uzunluğunun ≥%80\'i tahmin edilen duvarlarla örtülüyor. Ölçek hatası: bulunan piksel/metre ile gerçeği arasındaki fark.',
  "",
];
// Prettier-formatted markdown, so `pnpm lint` stays clean after a re-run.
const { format } = await import("prettier");
await writeFile(out, await format(lines.join("\n"), { parser: "markdown" }), "utf8");
console.log(`\n${cleanCorrect}/${cleanTotal} temiz duvar doğru → ${out}`);
