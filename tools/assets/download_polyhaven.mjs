#!/usr/bin/env node
// Downloads the CC0 Poly Haven assets listed in polyhaven.config.json into tools/assets/.cache.
// Usage: node tools/assets/download_polyhaven.mjs
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, ".cache", "polyhaven");
const config = JSON.parse(await readFile(path.join(here, "polyhaven.config.json"), "utf8"));
const MAPS = { Diffuse: "diff", nor_gl: "nor", Rough: "rough" };
const ALLOWED_HOSTS = new Set(["api.polyhaven.com", "dl.polyhaven.org"]);

async function get(url) {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`Refusing to download from ${host}`);
  const res = await fetch(url, { headers: { "User-Agent": "ev3d-asset-script" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

async function save(url, file, expectedSize) {
  try {
    if ((await stat(file)).size === expectedSize) return console.log("cached", path.basename(file));
  } catch {
    // Not cached yet.
  }
  const buf = Buffer.from(await (await get(url)).arrayBuffer());
  if (expectedSize && buf.length !== expectedSize) throw new Error(`Size mismatch for ${url}`);
  await writeFile(file, buf);
  console.log("saved", path.basename(file), `${(buf.length / 1e6).toFixed(2)} MB`);
}

await mkdir(cache, { recursive: true });
for (const h of config.hdri) {
  const files = await (await get(`https://api.polyhaven.com/files/${h.id}`)).json();
  for (const r of h.resolutions) {
    const f = files.hdri[r].hdr;
    await save(f.url, path.join(cache, `${h.name}_${r}.hdr`), f.size);
  }
}
for (const t of config.textures) {
  // Composed from another set (compose_herringbone.mjs), nothing to download.
  if (t.composedBy) continue;
  const info = await (await get(`https://api.polyhaven.com/info/${t.id}`)).json();
  await writeFile(
    path.join(cache, `${t.name}_info.json`),
    JSON.stringify({
      id: t.id,
      name: info.name,
      dimensions: info.dimensions,
      authors: info.authors,
    }),
  );
  const files = await (await get(`https://api.polyhaven.com/files/${t.id}`)).json();
  for (const [key, suffix] of Object.entries(MAPS)) {
    const f = files[key]?.["1k"]?.jpg;
    if (!f) throw new Error(`${t.id} has no 1k ${key} jpg`);
    await save(f.url, path.join(cache, `${t.name}_${suffix}_1k.jpg`), f.size);
  }
}
