#!/usr/bin/env node
// Renders 256×256 WebP thumbnails for catalog items through the dev server's /thumbs.html.
// Needs `pnpm dev` running. Usage: node tools/assets/thumbs.mjs [id ...]
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, "../../apps/web/public/assets");
const out = path.join(pub, "furniture", "thumbs");
const catalog = JSON.parse(await readFile(path.join(pub, "catalog.json"), "utf8"));
const only = process.argv.slice(2);
const base = process.env.EV3D_URL ?? "http://localhost:5173";

await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
page.on("pageerror", (e) => console.error("page:", e.message));
await page.goto(`${base}/thumbs.html`);
await page.waitForFunction(() => window.__thumbReady === true);
for (const item of catalog.items) {
  if (only.length && !only.includes(item.id)) continue;
  const url = await page.evaluate((id) => window.__thumb(id), item.id);
  const bytes = Buffer.from(url.split(",")[1], "base64");
  await writeFile(path.join(out, `${item.id}.webp`), bytes);
  console.log(`${item.id} ${(bytes.length / 1024).toFixed(1)} KB`);
}
await browser.close();
