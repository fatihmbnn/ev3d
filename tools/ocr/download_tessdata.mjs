// Downloads Tesseract LSTM "fast" language data (Apache-2.0) for local, offline OCR:
// apps/web/public/tessdata/{tur,eng}.traineddata. Only github raw URLs, size-checked.
// Usage: node tools/ocr/download_tessdata.mjs
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = join(root, "apps", "web", "public", "tessdata");
const FILES = [
  { lang: "tur", size: 4550554 },
  { lang: "eng", size: 4113088 },
];
await mkdir(out, { recursive: true });
for (const f of FILES) {
  const target = join(out, `${f.lang}.traineddata`);
  const have = await stat(target).catch(() => null);
  if (have?.size === f.size) {
    console.log(`${f.lang}: var`);
    continue;
  }
  const url = `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/${f.lang}.traineddata`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== f.size)
    throw new Error(`${f.lang}: beklenen ${f.size} bayt, gelen ${buf.length}`);
  await writeFile(target, buf);
  console.log(`${f.lang}: ${(buf.length / 1e6).toFixed(1)} MB indirildi`);
}
