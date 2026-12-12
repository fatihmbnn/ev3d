import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { analyzeModel, guessModelUnits, type ModelMesh } from "./analyze";

const root = join(__dirname, "..", "..", "..", "..", "tests", "fixtures", "formats", "glb");

/** GLB → world-space triangles, the way the web viewer sees them after loading. */
async function meshes(file: string): Promise<ModelMesh[]> {
  const doc = await new NodeIO().readBinary(new Uint8Array(readFileSync(join(root, file))));
  const out: ModelMesh[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION")!.getArray()!;
      const world = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) {
        const [x, y, z] = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
        world[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
        world[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        world[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
      out.push({ positions: world, indices: prim.getIndices()?.getArray() ?? null });
    }
  }
  return out;
}

describe("model analysis", () => {
  it("guesses units from the model height", () => {
    expect(guessModelUnits(2.8).unitLabel).toBe("m");
    expect(guessModelUnits(285).unitLabel).toBe("cm");
    expect(guessModelUnits(2850).unitLabel).toBe("mm");
  });

  it("takes the floor below a roof slab of the same size", () => {
    const quad = (y: number) => [0, y, 0, 0, y, 10, 10, y, 10, 0, y, 0, 0, y, 10, 10, y, 0];
    // Floor at 0, a flat roof at 3 m (both 100 m² facing up) and a 2 m² table top at 0.75 m.
    const table = [0, 0.75, 0, 0, 0.75, 1, 2, 0.75, 1, 0, 0.75, 0, 2, 0.75, 1, 2, 0.75, 0];
    const a = analyzeModel([{ positions: [...quad(3), ...table, ...quad(0)] }]);
    expect(a.floorY).toBeCloseTo(0, 3);
  });

  it("uses the lowest point when only wall tops face up (no floor slab)", () => {
    // Two 0.2 m thick, 10 m long walls from y = 0 to 2.7: only their tops face up.
    const top = (x: number) => [
      x,
      2.7,
      0,
      x,
      2.7,
      10,
      x + 0.2,
      2.7,
      10,
      x,
      2.7,
      0,
      x + 0.2,
      2.7,
      10,
      x + 0.2,
      2.7,
      0,
    ];
    const foot = [0, 0, 0, 10, 0, 0, 10, 0, 10];
    const a = analyzeModel([
      { positions: [...top(0), ...top(9.8), ...foot.map((v, i) => (i % 3 === 1 ? 0 : v))] },
    ]);
    expect(a.floorY).toBeCloseTo(0, 3);
  });

  for (const [file, offset] of [
    ["01-ev-2-1.glb", 0],
    ["02-cm-yukseltilmis-l.glb", 1.2],
  ] as const) {
    it(file, async () => {
      const exp = JSON.parse(
        readFileSync(join(root, file.replace(".glb", ".expected.json")), "utf8"),
      );
      const a = analyzeModel(await meshes(file));
      expect(a.unitLabel).toBe(exp.units ?? "m");
      expect(a.floorY * a.unitScale).toBeCloseTo(offset, 2);
      expect((a.max.y - a.floorY) * a.unitScale).toBeCloseTo(exp.model.height, 2);
      expect(a.size.x).toBeCloseTo(exp.model.size.x, 2);
      expect(a.size.z).toBeCloseTo(exp.model.size.z, 2);
    });
  }
});
