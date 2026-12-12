// Prints bounds (m, glTF Y-up), triangle count and material names of cached furniture sources.
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cache = path.join(path.dirname(fileURLToPath(import.meta.url)), ".cache", "furniture");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const id of (await readdir(cache)).sort()) {
  const info = JSON.parse(await readFile(path.join(cache, id, "info.json"), "utf8"));
  const doc = await io.read(path.join(cache, id, info.gltf));
  const root = doc.getRoot();
  let tris = 0;
  for (const m of root.listMeshes())
    for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
  const { min, max } = getBounds(root.getDefaultScene() ?? root.listScenes()[0]);
  const f = (v) => v.toFixed(2);
  console.log(
    `${id.padEnd(28)} w ${f(max[0] - min[0])} h ${f(max[1] - min[1])} d ${f(max[2] - min[2])} ` +
      `minY ${f(min[1])} c ${f((min[0] + max[0]) / 2)},${f((min[2] + max[2]) / 2)} tris ${tris} ` +
      `mats [${root
        .listMaterials()
        .map((m) => m.getName())
        .join(", ")}]`,
  );
}
