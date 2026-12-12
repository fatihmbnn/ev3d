// Generates the non-image fixture set (Faz 7): two files per format under
// tests/fixtures/formats/<format>/, each with <name>.expected.json (the true plan in metres).
// Usage: node tools/fixtures/generate_formats.mjs
// Needs tools/dwg/libredwg/dxf2dwg.exe for the DWG files (tools/dwg/README.md).
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { planToDxf } from "./dxf.mjs";
import { planToGlb } from "./glb.mjs";
import { planToIfc } from "./ifc.mjs";
import { plans } from "./plans.mjs";
import { planToSvg } from "./svg.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const outRoot = join(root, "tests", "fixtures", "formats");
const dxf2dwg = join(root, "tools", "dwg", "libredwg", "dxf2dwg.exe");

const expectedOf = (plan, extra = {}) => ({
  plan: { walls: plan.walls, openings: plan.openings, rooms: plan.rooms },
  ...extra,
});

async function write(format, file, data, expected) {
  const dir = join(outRoot, format);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, file), data);
  await writeFile(
    join(dir, file.replace(/\.[^.]+$/, ".expected.json")),
    JSON.stringify({ file, ...expected }, null, 2) + "\n",
  );
  const size = typeof data === "string" ? Buffer.byteLength(data) : data.byteLength;
  console.log(`${format}/${file}  ${(size / 1024).toFixed(0)} KB`);
}

await rm(outRoot, { recursive: true, force: true });

// --- DXF -------------------------------------------------------------------------------------
const dxfSpecs = [
  {
    file: "01-katmanli-2-1.dxf",
    plan: plans["daire-2-1"],
    opt: {
      unit: 1000,
      insunits: 4,
      wallStyle: "polyline",
      doorStyle: "block",
      layers: {
        wall: "A-WALL",
        door: "A-DOOR",
        window: "A-GLAZ",
        text: "A-ANNO",
        furniture: "A-FURN",
      },
    },
    extra: { units: "mm", unitsGuessed: false, unknownLayers: [] },
  },
  {
    file: "02-katman-eslestir-l.dxf",
    plan: plans["ev-l"],
    opt: {
      unit: 100,
      insunits: null,
      wallStyle: "lines",
      doorStyle: "exploded",
      layers: { wall: "KALIN", door: "KAPI", window: "PENCERE", text: "YAZI", frame: "0" },
    },
    // Walls are on a layer the importer cannot know: the user maps KALIN → Duvar.
    extra: {
      units: "cm",
      unitsGuessed: true,
      unknownLayers: ["KALIN"],
      mapLayers: { KALIN: "wall" },
    },
  },
];
for (const s of dxfSpecs) {
  await write("dxf", s.file, planToDxf(s.plan, s.opt), expectedOf(s.plan, s.extra));
}

// --- DWG (DXF → dxf2dwg) ----------------------------------------------------------------------
if (existsSync(dxf2dwg)) {
  await mkdir(join(outRoot, "dwg"), { recursive: true });
  for (const s of dxfSpecs) {
    const src = join(outRoot, "dxf", s.file);
    const dwgName = s.file.replace(/\.dxf$/, ".dwg");
    const dst = join(outRoot, "dwg", dwgName);
    execFileSync(dxf2dwg, ["-y", "-o", dst, src], { stdio: "ignore" });
    const bytes = await readFile(dst);
    await write("dwg", dwgName, bytes, expectedOf(s.plan, s.extra));
  }
} else {
  console.warn("dxf2dwg not found: DWG fixtures skipped (tools/dwg/README.md)");
}

// --- SVG ---------------------------------------------------------------------------------------
const svgSpecs = [
  { file: "01-cizgi-2-1.svg", plan: plans["daire-2-1"], opt: { ppm: 50, wallStyle: "stroke" } },
  {
    file: "02-dolgu-l.svg",
    plan: plans["ev-l"],
    opt: { ppm: 25, wallStyle: "fill", group: "translate(40 30) scale(2)", groupScale: 2 },
  },
];
const svgText = {};
for (const s of svgSpecs) {
  svgText[s.file] = planToSvg(s.plan, s.opt);
  await write("svg", s.file, svgText[s.file], expectedOf(s.plan));
}

// --- PDF (Chromium print: vector from SVG, raster from a plan image) ----------------------------
const browser = await chromium.launch();
const page = await browser.newPage();
async function printPdf(html, width, height) {
  await page.setContent(
    `<!doctype html><html><head><style>@page{margin:0}html,body{margin:0}svg,img{display:block}</style></head><body>${html}</body></html>`,
  );
  return page.pdf({ width: `${width}px`, height: `${height}px`, printBackground: true });
}
{
  const svg = svgText["01-cizgi-2-1.svg"];
  const [, w, h] = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
  const pdf = await printPdf(svg.replace(/^<\?xml[^>]*>\s*/, ""), Math.ceil(+w), Math.ceil(+h));
  await write("pdf", "01-vektor-2-1.pdf", pdf, expectedOf(plans["daire-2-1"], { kind: "vector" }));
}
{
  // A scanned page: only an image, no vector paths or text.
  const png = await readFile(join(root, "tests", "fixtures", "plans", "02-temiz-l.png"));
  const exp = JSON.parse(
    await readFile(join(root, "tests", "fixtures", "plans", "02-temiz-l.expected.json"), "utf8"),
  );
  const dims = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return { w: img.naturalWidth, h: img.naturalHeight };
    },
    `data:image/png;base64,${png.toString("base64")}`,
  );
  const pdf = await printPdf(
    `<img src="data:image/png;base64,${png.toString("base64")}" style="display:block;width:${dims.w}px;height:${dims.h}px">`,
    dims.w,
    dims.h,
  );
  await write("pdf", "02-taranmis-l.pdf", pdf, { plan: exp.plan, kind: "raster" });
}
{
  // Brochure-like file: a text-only cover, the plan on page 2 (page picker).
  const svg = svgText["02-dolgu-l.svg"];
  const [, w, h] = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
  const cover = `<div style="width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;font:48px sans-serif;break-after:page">Satılık Daire — Kat Planı</div>`;
  const pdf = await printPdf(
    cover + svg.replace(/^<\?xml[^>]*>\s*/, ""),
    Math.ceil(+w),
    Math.ceil(+h),
  );
  await write(
    "pdf",
    "03-iki-sayfa-l.pdf",
    pdf,
    expectedOf(plans["ev-l"], { kind: "vector", pages: 2, planPage: 2 }),
  );
}
await browser.close();

// --- IFC ---------------------------------------------------------------------------------------
await write(
  "ifc",
  "01-ifc4-2-1.ifc",
  planToIfc(plans["daire-2-1"], { schema: "IFC4", unit: 1 }),
  expectedOf(plans["daire-2-1"], { schema: "IFC4" }),
);
await write(
  "ifc",
  "02-ifc2x3-mm-l.ifc",
  planToIfc(plans["ev-l"], { schema: "IFC2X3", unit: 1000 }),
  expectedOf(plans["ev-l"], { schema: "IFC2X3" }),
);

// --- GLB ---------------------------------------------------------------------------------------
const glbExpected = (plan) => {
  const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
  // Footprint of the model in metres (floor slab = walls + 12.5 cm).
  return {
    model: {
      floorY: 0,
      size: {
        x: Math.max(...xs) - Math.min(...xs) + 0.25,
        z: Math.max(...ys) - Math.min(...ys) + 0.25,
      },
      height: 2.7,
    },
  };
};
await write(
  "glb",
  "01-ev-2-1.glb",
  await planToGlb(plans["daire-2-1"]),
  glbExpected(plans["daire-2-1"]),
);
await write(
  "glb",
  "02-cm-yukseltilmis-l.glb",
  await planToGlb(plans["ev-l"], { scale: 100, offsetY: 120 }),
  { ...glbExpected(plans["ev-l"]), units: "cm" },
);
