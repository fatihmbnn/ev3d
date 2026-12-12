// Generates the synthetic floor plan fixture set: tests/fixtures/plans/<name>.{png,jpg} plus
// <name>.expected.json (the true plan in metres). Rendering runs in headless Chromium (canvas 2D).
// Usage: node tools/fixtures/generate.mjs
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const outDir = join(root, "tests", "fixtures", "plans");

const bases = JSON.parse(await readFile(join(here, "bases.json"), "utf8"));
const sample = JSON.parse(
  await readFile(join(root, "apps", "web", "public", "samples", "daire-2-1.json"), "utf8"),
);

const THICK = { exterior: 0.25, interior: 0.12 };

function fromCompact(key, b) {
  const walls = b.walls.map(([ax, ay, bx, by, kind], i) => ({
    id: `w${i}`,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thickness: THICK[kind],
    height: 2.7,
    kind,
  }));
  const openings = b.openings.map(([wi, type, offset, width, swing], i) => ({
    id: `o${i}`,
    wallId: `w${wi}`,
    type,
    offset,
    width,
    height: type === "window" ? 1.3 : 2.1,
    sill: type === "window" ? 0.9 : 0,
    swing,
    swingSide: "front",
  }));
  const rooms = b.rooms.map(([name, type, flat], i) => {
    const polygon = [];
    for (let k = 0; k < flat.length; k += 2) polygon.push({ x: flat[k], y: flat[k + 1] });
    return { id: `r${i}`, name, type, polygon };
  });
  return { id: key, name: b.name, walls, openings, rooms };
}

function fromSample() {
  const f = sample.floors[0];
  return {
    id: "daire-2-1",
    name: sample.name,
    walls: f.walls,
    openings: f.openings,
    rooms: f.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, polygon: r.polygon })),
  };
}

const plans = {
  "daire-2-1": fromSample(),
  ...Object.fromEntries(
    Object.entries(bases)
      .filter(([k]) => !k.startsWith("_") && k !== "variants")
      .map(([k, b]) => [k, fromCompact(k, b)]),
  ),
};

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><html><body></body></html>");
await page.addScriptTag({ path: join(here, "render.js") });

let seed = 11;
for (const v of bases.variants) {
  const plan = plans[v.base];
  const spec = { plan, style: v.style, dims: !!v.dims, labels: v.labels !== false, seed: seed++ };
  const res = await page.evaluate((s) => window.renderFixture(s), spec);
  const bytes = Buffer.from(res.dataUrl.split(",")[1], "base64");
  const file = `${v.file}.${res.ext}`;
  await writeFile(join(outDir, file), bytes);
  const expected = {
    file,
    variant: v.style,
    clean: !!v.clean,
    hasDimensions: !!v.dims,
    hasLabels: v.labels !== false,
    // Image pixels per metre and the image pixel of plan (0,0), before photo/scan distortion.
    pixelsPerMeter: res.pixelsPerMeter,
    origin: res.origin,
    plan: {
      walls: plan.walls,
      openings: plan.openings,
      rooms: plan.rooms,
    },
  };
  await writeFile(
    join(outDir, `${v.file}.expected.json`),
    JSON.stringify(expected, null, 2) + "\n",
  );
  console.log(`${file}  ${res.width}×${res.height}  ${(bytes.length / 1024).toFixed(0)} KB`);
}
await browser.close();
