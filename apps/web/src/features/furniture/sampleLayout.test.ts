import { readFileSync, writeFileSync } from "node:fs";
import {
  findCollisions,
  furnitureObstacles,
  normalizePlan,
  Plan,
  resolvePose,
  stretchedSpec,
  wallFaces,
  type FurnitureInstance,
  type PlacedItem,
} from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import type { Catalog } from "./catalog";

const root = new URL("../../../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const catalogPath = "apps/web/public/assets/catalog.json";
const FACING: Record<string, number> = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 };

interface Intent {
  catalogId: string;
  x: number;
  y: number;
  facing: string;
  room: string;
  /** Width factor of fitted units (FurnitureInstance.stretch). */
  stretch?: number;
}

/**
 * The 50-item performance scene (doc §14 Faz 6): every pose goes through the app's snap and
 * height rules and the result must be collision-free. EV3D_WRITE_SAMPLE=1 writes
 * apps/web/public/samples/daire-2-1-esyali.json.
 */
describe("furnished sample layout", () => {
  const catalog = JSON.parse(read(catalogPath)) as Catalog;
  const byId = new Map(catalog.items.map((i) => [i.id, i]));
  const { plan } = normalizePlan(
    Plan.parse(JSON.parse(read("apps/web/public/samples/daire-2-1.json"))),
  );
  const floor = plan.floors[0]!;
  const intents = (JSON.parse(read("tools/fixtures/furnished_layout.json")) as { items: Intent[] })
    .items;
  const faces = wallFaces(floor.walls);
  const solids = furnitureObstacles(floor.walls, floor.openings);

  const placed: PlacedItem[] = [];
  const furniture: FurnitureInstance[] = intents.map((it, i) => {
    const item = byId.get(it.catalogId);
    const spec = item && stretchedSpec(item, it.stretch);
    if (!spec) throw new Error(`unknown catalog id ${it.catalogId}`);
    const id = `demo-${String(i + 1).padStart(2, "0")}-${it.catalogId}`;
    const pose = resolvePose(
      id,
      spec,
      { x: it.x, z: it.y, rotationY: FACING[it.facing]! },
      {
        faces,
        solids,
        others: placed,
        wallHeight: plan.settings.defaultWallHeight,
      },
    );
    placed.push({
      id,
      position: { x: pose.x, y: pose.y, z: pose.z },
      rotationY: pose.rotationY,
      scale: 1,
      spec,
    });
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      id,
      catalogId: it.catalogId,
      position: { x: r(pose.x), y: r(pose.y), z: r(pose.z) },
      rotationY: r(pose.rotationY),
      scale: 1,
      ...(it.stretch ? { stretch: it.stretch } : {}),
      materialOverrides: {},
      roomId: it.room,
    };
  });

  it("has 50 items with repeated ones above the instancing threshold", () => {
    expect(furniture).toHaveLength(50);
    const counts = new Map<string, number>();
    for (const f of furniture) counts.set(f.catalogId, (counts.get(f.catalogId) ?? 0) + 1);
    // Doc §9: InstancedMesh above 3 copies; the scene must exercise it.
    expect([...counts.values()].filter((n) => n > 3).length).toBeGreaterThanOrEqual(3);
  });

  it("places every item without collisions", () => {
    const problems = placed
      .map((p) => ({ id: p.id, hits: findCollisions(p, placed, solids) }))
      .filter((r) => r.hits.furniture.length || r.hits.walls.length)
      .map(
        (r) =>
          `${r.id}: ${[...r.hits.furniture, ...r.hits.walls.map((w) => `wall ${w}`)].join(", ")}`,
      );
    expect(problems).toEqual([]);
  });

  it("keeps on-surface items on top of their support", () => {
    const tv = furniture.find((f) => f.catalogId === "tv_flat")!;
    expect(tv.position.y).toBeCloseTo(byId.get("tv_cabinet")!.dimensions.h, 2);
    const plant = furniture.find((f) => f.catalogId === "plant_small")!;
    expect(plant.position.y).toBeCloseTo(byId.get("side_table")!.dimensions.h, 2);
  });

  it.runIf(process.env.EV3D_WRITE_SAMPLE === "1")("writes the furnished sample", () => {
    const out = {
      ...plan,
      id: "sample-2-1-furnished",
      name: "Örnek 2+1 (eşyalı)",
      floors: [{ ...floor, furniture }, ...plan.floors.slice(1)],
    };
    writeFileSync(
      new URL("apps/web/public/samples/daire-2-1-esyali.json", root),
      JSON.stringify(out, null, 2) + "\n",
    );
  });
});
