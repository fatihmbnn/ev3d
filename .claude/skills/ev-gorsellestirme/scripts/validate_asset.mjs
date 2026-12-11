// Kullanım: node validate_asset.mjs model.glb [--w 2.1 --d 0.9 --h 0.85]
// Gerekli: npm i -D @gltf-transform/core @gltf-transform/extensions meshoptimizer
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { getBounds } from "@gltf-transform/core";
import { statSync } from "node:fs";

const file = process.argv[2];
if (!file) { console.error("Kullanım: node validate_asset.mjs model.glb [--w --d --h]"); process.exit(2); }
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? parseFloat(process.argv[i + 1]) : undefined; };
const expected = { w: arg("--w"), d: arg("--d"), h: arg("--h") };

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(file);
const root = doc.getRoot();

let triangles = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const idx = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  triangles += idx ? idx.getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
}

const scene = root.getDefaultScene() ?? root.listScenes()[0];
const { min, max } = getBounds(scene);
const size = { w: max[0] - min[0], h: max[1] - min[1], d: max[2] - min[2] };
const bytes = statSync(file).size;

const errors = [];
if (bytes > 1.5 * 1024 * 1024) errors.push(`Dosya çok büyük: ${(bytes / 1048576).toFixed(2)} MB (> 1.5 MB)`);
if (triangles > 30000) errors.push(`Üçgen sayısı fazla: ${triangles} (> 30000)`);
if (Math.abs(min[1]) > 0.01) errors.push(`Pivot tabanda değil: minY = ${min[1].toFixed(3)} (0 olmalı)`);
const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
if (Math.abs(cx) > 0.02 || Math.abs(cz) > 0.02) errors.push(`Pivot yatayda ortalı değil: x=${cx.toFixed(3)} z=${cz.toFixed(3)}`);
if (size.h > 5 || size.w > 10) errors.push(`Boyut mantıksız, birim hatası olabilir (cm/mm?): ${JSON.stringify(size)}`);
for (const k of ["w", "d", "h"]) {
  if (expected[k] && Math.abs(size[k] - expected[k]) / expected[k] > 0.05)
    errors.push(`${k} katalogla uyumsuz: ${size[k].toFixed(3)} m (beklenen ${expected[k]} m, ±%5)`);
}

console.log(JSON.stringify({ file, bytes, triangles, size, ok: errors.length === 0, errors }, null, 2));
process.exit(errors.length ? 1 : 0);
