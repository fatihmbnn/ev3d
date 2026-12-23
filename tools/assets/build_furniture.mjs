#!/usr/bin/env node
// Builds the furniture catalog from cached sources (doc §11):
//   normalize (bake transforms, scale, front +Z, pivot at base centre, metres)
//   → triangle budget (meshopt simplify) → KTX2 textures → meshopt geometry → GLB
// and writes apps/web/public/assets/catalog.json. Thumbnails: tools/assets/thumbs.mjs.
// Usage: node tools/assets/build_furniture.mjs [id ...]
import { readFile, mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import {
  clearNodeTransform,
  dedup,
  flatten,
  join,
  listTextureSlots,
  meshopt,
  palette,
  prune,
  simplify,
  transformMesh,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { encodeToKTX2 } from "ktx2-encoder";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, ".cache");
const outDir = path.resolve(here, "../../apps/web/public/assets/furniture");
const catalogFile = path.resolve(here, "../../apps/web/public/assets/catalog.json");
const config = JSON.parse(await readFile(path.join(here, "furniture.config.json"), "utf8"));
const only = process.argv.slice(2);

const MAX_BYTES = 1.5 * 1024 * 1024;
const BUDGET = { small: 5000, medium: 15000, large: 30000 };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

// ----------------------------------------------------------------------------- textures

function decodeImage(bytes, mime) {
  if (mime === "image/png") {
    const png = PNG.sync.read(Buffer.from(bytes));
    return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
  }
  const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
}

/** 2× box downsample until the longest side is ≤ max. */
function fit(img, max) {
  let { width: w, height: h, data } = img;
  while (Math.max(w, h) > max) {
    const nw = Math.max(1, w >> 1);
    const nh = Math.max(1, h >> 1);
    const out = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++)
        for (let c = 0; c < 4; c++) {
          const i = (x2, y2) => data[(Math.min(y2, h - 1) * w + Math.min(x2, w - 1)) * 4 + c];
          out[(y * nw + x) * 4 + c] =
            (i(2 * x, 2 * y) +
              i(2 * x + 1, 2 * y) +
              i(2 * x, 2 * y + 1) +
              i(2 * x + 1, 2 * y + 1)) >>
            2;
        }
    w = nw;
    h = nh;
    data = out;
  }
  return { width: w, height: h, data };
}

/** Writes a raw RGBA image as an uncompressed PNG so ktx2-encoder can decode it. */
const asPng = (img) => {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return new Uint8Array(PNG.sync.write(png));
};
const pngDecoder = async (buffer) => decodeImage(buffer, "image/png");

const COLOR = {
  isUASTC: false,
  qualityLevel: 200,
  compressionLevel: 3,
  isPerceptual: true,
  isSetKTX2SRGBTransferFunc: true,
};
const NORMAL = {
  isUASTC: true,
  isNormalMap: true,
  isPerceptual: false,
  isSetKTX2SRGBTransferFunc: false,
  needSupercompression: true,
  enableRDO: true,
  rdoQualityLevel: 3,
};
const DATA = {
  isUASTC: false,
  qualityLevel: 160,
  compressionLevel: 3,
  isPerceptual: false,
  isSetKTX2SRGBTransferFunc: false,
};

async function compressTextures(doc, sources, max) {
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const tex of doc.getRoot().listTextures()) {
    // Palette textures are a few texels with NEAREST filtering: keep them lossless PNG.
    if (tex.getName().startsWith("Palette")) continue;
    const src = sources.get(tex);
    const slots = listTextureSlots(tex);
    const opts = slots.some((s) => s.startsWith("normal"))
      ? NORMAL
      : slots.some((s) => /baseColor|emissive|sheenColor|specularColor/.test(s))
        ? COLOR
        : DATA;
    const img = fit(decodeImage(src.image, src.mime), max);
    const ktx2 = await encodeToKTX2(asPng(img), {
      generateMipmap: true,
      imageDecoder: pngDecoder,
      ...opts,
    });
    tex
      .setImage(ktx2)
      .setMimeType("image/ktx2")
      .setURI(tex.getURI().replace(/\.\w+$/, ".ktx2"));
  }
}

/**
 * ETC1S drops the alpha channel, so glass (alpha-blended, alpha in the colour texture) would turn
 * opaque. Such materials get their texture's average colour and alpha as constant factors.
 */
function flattenBlendTextures(doc) {
  for (const m of doc.getRoot().listMaterials()) {
    const tex = m.getBaseColorTexture();
    if (m.getAlphaMode() !== "BLEND" || !tex) continue;
    const img = decodeImage(tex.getImage(), tex.getMimeType());
    const sum = [0, 0, 0, 0];
    const n = img.width * img.height;
    for (let i = 0; i < n * 4; i += 4) for (let c = 0; c < 4; c++) sum[c] += img.data[i + c];
    const lin = (v) => Math.pow(v / n / 255, 2.2);
    const f = m.getBaseColorFactor();
    let alpha = f[3] * (sum[3] / n / 255);
    // A blended material whose texture carries no real alpha (e.g. a JPEG smudge map on picture
    // glass) would turn into an opaque panel hiding what is behind it: treat it as clear glass.
    if (alpha > 0.9) {
      alpha = 0.12;
      m.setMetallicFactor(0).setRoughnessFactor(0.08).setMetallicRoughnessTexture(null);
      console.warn(`  ${m.getName()}: blend texture without alpha → clear glass`);
    }
    m.setBaseColorFactor([f[0] * lin(sum[0]), f[1] * lin(sum[1]), f[2] * lin(sum[2]), alpha]);
    m.setBaseColorTexture(null);
  }
}

/**
 * Merges the untextured detail materials of a model (countertop, plinth, ceramic, steel…) into
 * one material with tiny palette textures, so each model costs fewer draw calls. User-editable
 * slots and alpha-blended glass stay separate: a throwaway texture hides them from palette().
 */
async function mergeDetailMaterials(doc) {
  const root = doc.getRoot();
  const hidden = [];
  const tag = doc
    .createTexture("keep")
    .setImage(new Uint8Array([0]))
    .setMimeType("image/png");
  for (const m of root.listMaterials()) {
    const isSlot = config.slotPresets[m.getName()] && config.slotPresets[m.getName()] !== "none";
    if ((isSlot || m.getAlphaMode() === "BLEND") && !m.getBaseColorTexture()) {
      m.setBaseColorTexture(tag);
      hidden.push(m);
    }
  }
  await doc.transform(palette({ min: 2 }), join());
  for (const m of hidden) m.setBaseColorTexture(null);
  tag.dispose();
  for (const m of root.listMaterials())
    if (m.getName().startsWith("PaletteMaterial")) m.setName("detay");
}

// ----------------------------------------------------------------------------- geometry

const triCount = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce(
      (n, p) =>
        n +
        (p.getIndices() ? p.getIndices().getCount() : p.getAttribute("POSITION").getCount()) / 3,
      0,
    );

function sceneBounds(doc) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  return getBounds(scene);
}

/** Bakes every node transform into the vertices, then applies the item's scale/rotation. */
function normalize(doc, item) {
  const root = doc.getRoot();
  for (const a of root.listAnimations()) a.dispose();
  for (const s of root.listSkins()) s.dispose();
  for (const n of root.listNodes()) n.setSkin(null);
  for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
  const s = item.scale ?? 1;
  const r = ((item.rotateY ?? 0) * Math.PI) / 180;
  const c = Math.cos(r);
  const sn = Math.sin(r);
  // Column-major 4×4: rotate about Y, then uniform scale.
  const m = [c * s, 0, -sn * s, 0, 0, s, 0, 0, sn * s, 0, c * s, 0, 0, 0, 0, 1];
  for (const mesh of root.listMeshes()) transformMesh(mesh, m);
  const { min, max } = sceneBounds(doc);
  const t = [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    -(min[0] + max[0]) / 2,
    -min[1],
    -(min[2] + max[2]) / 2,
    1,
  ];
  for (const mesh of root.listMeshes()) transformMesh(mesh, t);
}

/** Names the material covering the most triangles "ana" (catalog slot) when the item asks for it. */
function nameMainMaterial(doc, item) {
  if (!item.options?.ana || item.options.ana === "none") return [];
  // Procedural pieces name their slots themselves.
  if (
    doc
      .getRoot()
      .listMaterials()
      .some((m) => m.getName() === "ana")
  )
    return ["ana"];
  const tris = new Map();
  for (const p of doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())) {
    const mat = p.getMaterial();
    if (!mat) continue;
    tris.set(mat, (tris.get(mat) ?? 0) + (p.getIndices()?.getCount() ?? 0));
  }
  const main = [...tris].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!main) return [];
  main.setName("ana");
  return ["ana"];
}

const sizeClass = (d) => {
  const m = Math.max(d.w, d.d, d.h);
  return m < 0.6 ? "small" : m < 1.5 ? "medium" : "large";
};

// ----------------------------------------------------------------------------- build

async function build(item) {
  const src = item.polyhaven
    ? path.join(
        cache,
        "furniture",
        item.polyhaven,
        JSON.parse(
          await readFile(path.join(cache, "furniture", item.polyhaven, "info.json"), "utf8"),
        ).gltf,
      )
    : path.join(cache, "procedural", `${item.procedural}.glb`);
  const info = item.polyhaven
    ? JSON.parse(await readFile(path.join(cache, "furniture", item.polyhaven, "info.json"), "utf8"))
    : null;

  let bytes;
  let report;
  const target = path.join(outDir, `${item.id}.glb`);
  const [srcStat, outStat] = await Promise.all([stat(src), stat(target).catch(() => null)]);
  if (!process.env.FORCE && outStat && outStat.mtimeMs > srcStat.mtimeMs) {
    // Up to date: read the facts back from the built GLB instead of re-encoding (slow).
    const doc = await io.read(target);
    const { min, max: hi } = sceneBounds(doc);
    const names = doc
      .getRoot()
      .listMaterials()
      .map((m) => m.getName());
    bytes = await readFile(target);
    report = {
      dims: { w: hi[0] - min[0], d: hi[2] - min[2], h: hi[1] - min[1] },
      cls: "-",
      before: triCount(doc),
      after: triCount(doc),
      slots: names.filter(
        (n) => n === "ana" || (config.slotPresets[n] && config.slotPresets[n] !== "none"),
      ),
      texMax: "kept",
    };
  }
  for (const max of report ? [] : [1024, 512, 256]) {
    const doc = await io.read(src);
    doc.setLogger({ debug() {}, info() {}, warn() {}, error: console.error });
    normalize(doc, item);
    await doc.transform(flatten(), dedup(), weld(), join(), prune());
    const { min, max: hi } = sceneBounds(doc);
    const dims = { w: hi[0] - min[0], d: hi[2] - min[2], h: hi[1] - min[1] };
    const cls = sizeClass(dims);
    const before = triCount(doc);
    if (before > BUDGET[cls]) {
      await doc.transform(
        simplify({
          simplifier: MeshoptSimplifier,
          ratio: (BUDGET[cls] * 0.95) / before,
          error: 0.004,
        }),
      );
    }
    const slots = [...nameMainMaterial(doc, item)];
    for (const m of doc.getRoot().listMaterials()) {
      const n = m.getName();
      if (n !== "ana" && config.slotPresets[n] && config.slotPresets[n] !== "none") slots.push(n);
    }
    flattenBlendTextures(doc);
    if (item.procedural) await mergeDetailMaterials(doc);
    const sources = new Map(
      doc
        .getRoot()
        .listTextures()
        .map((t) => [t, { image: t.getImage(), mime: t.getMimeType() }]),
    );
    if ([...sources.keys()].some((t) => !t.getName().startsWith("Palette")))
      await compressTextures(doc, sources, max);
    await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    bytes = await io.writeBinary(doc);
    report = {
      dims,
      cls,
      before,
      after: triCount(doc),
      slots: [...new Set(slots)],
      texMax: sources.size ? max : 0,
    };
    if (bytes.length <= MAX_BYTES) break;
  }
  if (bytes.length > MAX_BYTES)
    throw new Error(`${item.id}: ${(bytes.length / 1e6).toFixed(2)} MB > 1.5 MB`);
  if (report.texMax !== "kept") await writeFile(target, bytes);

  const round = (v) => Math.round(v * 1000) / 1000;
  const dims = { w: round(report.dims.w), d: round(report.dims.d), h: round(report.dims.h) };
  if (item.dimensions) {
    for (const k of ["w", "d", "h"]) {
      const want = item.dimensions[k];
      if (Math.abs(dims[k] - want) > Math.max(0.05 * want, 0.005))
        (process.env.STRICT === "0"
          ? console.warn
          : (m) => {
              throw new Error(m);
            })(`${item.id}: ${k} ${dims[k]} m, expected ${want} m (±5%)`);
    }
  }
  const materialSlots = {};
  for (const slot of report.slots) {
    const preset = slot === "ana" ? item.options.ana : config.slotPresets[slot];
    materialSlots[slot] = config.presets[preset];
  }
  const entry = {
    id: item.id,
    name: item.name,
    category: item.category,
    tags: item.tags,
    model: `/assets/furniture/${item.id}.glb`,
    thumbnail: `/assets/furniture/thumbs/${item.id}.webp`,
    dimensions: dims,
    placement: item.placement,
    snapToWall: item.snapToWall,
    ...(item.mountHeight ? { mountHeight: item.mountHeight } : {}),
    materialSlots,
    triangles: report.after,
    bytes: bytes.length,
    license: "CC0",
    source: item.polyhaven
      ? `https://polyhaven.com/a/${item.polyhaven}`
      : "ev3d (tools/blender/procedural_furniture.py)",
    authors: info ? Object.keys(info.authors ?? {}) : ["ev3d"],
  };
  console.log(
    `${item.id.padEnd(20)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB  tris ${String(report.before).padStart(6)} → ${String(report.after).padStart(6)} (${report.cls})  ` +
      `${dims.w}×${dims.d}×${dims.h} m  tex ${report.texMax || "-"}  slots [${report.slots.join(", ")}]`,
  );
  return entry;
}

await mkdir(outDir, { recursive: true });
const previous = await stat(catalogFile)
  .then(async () => JSON.parse(await readFile(catalogFile, "utf8")))
  .catch(() => ({ items: [] }));
const keep = new Map(previous.items.map((e) => [e.id, e]));
for (const item of config.items) {
  if (only.length && !only.includes(item.id)) continue;
  keep.set(item.id, await build(item));
}
const items = config.items.map((i) => keep.get(i.id)).filter(Boolean);
const catalog = { version: 1, categories: config.categories, materials: config.materials, items };
await writeFile(catalogFile, JSON.stringify(catalog, null, 2) + "\n");
console.log(`catalog: ${items.length} items`);
