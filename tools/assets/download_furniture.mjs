#!/usr/bin/env node
// Downloads the Poly Haven (CC0) furniture models listed in furniture.config.json as 1k glTF
// into tools/assets/.cache/furniture/<id>/ (gltf + bin + textures) with their author info.
// Usage: node tools/assets/download_furniture.mjs
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, ".cache", "furniture");
const config = JSON.parse(await readFile(path.join(here, "furniture.config.json"), "utf8"));
const ALLOWED_HOSTS = new Set(["api.polyhaven.com", "dl.polyhaven.org"]);

async function get(url) {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`Refusing to download from ${host}`);
  const res = await fetch(url, { headers: { "User-Agent": "ev3d-asset-script" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

async function save(url, file, size) {
  const have = await stat(file).catch(() => null);
  if (have && have.size === size) return false;
  const buf = Buffer.from(await (await get(url)).arrayBuffer());
  if (size && buf.length !== size) throw new Error(`Size mismatch for ${url}`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, buf);
  return true;
}

let total = 0;
for (const item of config.items.filter((i) => i.polyhaven)) {
  const id = item.polyhaven;
  const dir = path.join(cache, id);
  const files = await (await get(`https://api.polyhaven.com/files/${id}`)).json();
  const g = files.gltf?.["1k"]?.gltf;
  if (!g) throw new Error(`${id}: no 1k glTF`);
  // Keep the relative layout the .gltf expects (textures/…).
  const name = path.basename(new URL(g.url).pathname);
  let fresh = await save(g.url, path.join(dir, name), g.size);
  let bytes = g.size;
  for (const [rel, f] of Object.entries(g.include ?? {})) {
    if (rel.includes("..") || path.isAbsolute(rel)) throw new Error(`${id}: bad path ${rel}`);
    fresh = (await save(f.url, path.join(dir, rel), f.size)) || fresh;
    bytes += f.size;
  }
  const info = await (await get(`https://api.polyhaven.com/info/${id}`)).json();
  await writeFile(
    path.join(dir, "info.json"),
    JSON.stringify({ id, name: info.name, authors: info.authors, gltf: name }, null, 2),
  );
  total += bytes;
  console.log(`${fresh ? "saved " : "cached"} ${id} ${(bytes / 1e6).toFixed(2)} MB`);
}
console.log(`total ${(total / 1e6).toFixed(1)} MB`);
