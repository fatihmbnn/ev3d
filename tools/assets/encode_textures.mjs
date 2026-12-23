#!/usr/bin/env node
// Encodes cached Poly Haven textures to KTX2 (Basis) and copies HDRIs into apps/web/public/assets.
// Writes apps/web/public/assets/textures/materials.json with the real-world tile size of each set.
// Usage: node tools/assets/encode_textures.mjs [texture name ...]  (default: all + HDRIs)
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import { encodeToKTX2 } from "ktx2-encoder";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, ".cache", "polyhaven");
const out = path.resolve(here, "../../apps/web/public/assets");
const config = JSON.parse(await readFile(path.join(here, "polyhaven.config.json"), "utf8"));

const only = process.argv.slice(2);

const imageDecoder = async (buffer) => {
  const img = jpeg.decode(buffer, {
    useTArray: true,
    formatAsRGBA: true,
    maxMemoryUsageInMB: 1024,
  });
  return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
};

const MAP_OPTIONS = {
  // Colour: ETC1S keeps files small; sRGB.
  diff: {
    isUASTC: false,
    qualityLevel: 200,
    compressionLevel: 3,
    isPerceptual: true,
    isSetKTX2SRGBTransferFunc: true,
  },
  // Normals: UASTC for quality, linear.
  nor: {
    isUASTC: true,
    isNormalMap: true,
    isPerceptual: false,
    isSetKTX2SRGBTransferFunc: false,
    needSupercompression: true,
    enableRDO: true,
    rdoQualityLevel: 3,
  },
  // Roughness: linear single-channel data in ETC1S.
  rough: {
    isUASTC: false,
    qualityLevel: 160,
    compressionLevel: 3,
    isPerceptual: false,
    isSetKTX2SRGBTransferFunc: false,
  },
};

await mkdir(path.join(out, "textures"), { recursive: true });
await mkdir(path.join(out, "hdri"), { recursive: true });

const manifestFile = path.join(out, "textures", "materials.json");
const manifest = only.length ? JSON.parse(await readFile(manifestFile, "utf8")) : {};
for (const t of config.textures) {
  if (only.length && !only.includes(t.name)) continue;
  const info = JSON.parse(await readFile(path.join(cache, `${t.name}_info.json`), "utf8"));
  const maps = {};
  for (const [suffix, options] of Object.entries(MAP_OPTIONS)) {
    const src = await readFile(path.join(cache, `${t.name}_${suffix}_1k.jpg`));
    const ktx2 = await encodeToKTX2(new Uint8Array(src), {
      generateMipmap: true,
      imageDecoder,
      ...options,
    });
    const file = `${t.name}_${suffix}.ktx2`;
    await writeFile(path.join(out, "textures", file), ktx2);
    maps[suffix] = `/assets/textures/${file}`;
    console.log(file, `${(ktx2.length / 1024).toFixed(0)} KB`);
  }
  // Poly Haven dimensions are in millimetres (width, height).
  const [w, h] = info.dimensions ?? [2000, 2000];
  manifest[t.name] = {
    maps,
    size: { w: w / 1000, h: h / 1000 },
    ...(info.rotation ? { rotation: info.rotation } : {}),
    source: `https://polyhaven.com/a/${t.id}`,
    title: info.name,
    authors: Object.keys(info.authors ?? {}),
    license: "CC0",
  };
}
await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + "\n");

for (const h of only.length ? [] : config.hdri) {
  for (const r of h.resolutions) {
    await copyFile(
      path.join(cache, `${h.name}_${r}.hdr`),
      path.join(out, "hdri", `${h.name}_${r}.hdr`),
    );
    console.log(`hdri/${h.name}_${r}.hdr`);
  }
}
