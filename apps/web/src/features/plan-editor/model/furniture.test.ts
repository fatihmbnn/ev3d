import type { Plan } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import type { CatalogItem } from "../../furniture/catalog";
import { addWall, emptyPlan, floorOf } from "./commands";
import {
  deleteFurniture,
  drawnItems,
  furnitureAt,
  placeFurniture,
  turnFurniture,
} from "./furniture";
import { furnitureSymbol, type Stroke } from "./furnitureSymbol";

const spec = (id: string, w: number, d: number, h: number, more: Partial<CatalogItem> = {}) =>
  ({
    id,
    category: "masa",
    placement: "floor",
    snapToWall: false,
    dimensions: { w, d, h },
    ...more,
  }) as CatalogItem;
const byId = new Map(
  [
    spec("sofa", 2, 0.9, 0.8, { category: "oturma", snapToWall: true }),
    spec("table", 1.2, 0.8, 0.75),
    spec("vase", 0.2, 0.2, 0.4, { placement: "on_surface" }),
    spec("rug", 2, 1.4, 0.01),
    spec("ceiling_lamp", 0.4, 0.4, 0.9, { placement: "ceiling" }),
  ].map((s) => [s.id, s]),
);

/** 5 × 4 m room with a table, a vase on it and a rug and a lamp around the same point. */
function furnished(): Plan {
  let plan = emptyPlan();
  for (const [a, b] of [
    [0, 0, 5, 0],
    [5, 0, 5, 4],
    [5, 4, 0, 4],
    [0, 4, 0, 0],
  ].map(([x0, y0, x1, y1]) => [
    { x: x0!, y: y0! },
    { x: x1!, y: y1! },
  ]))
    plan = addWall(plan, a!, b!, "exterior").plan;
  const item = (catalogId: string, x: number, z: number, y = 0) => ({
    id: catalogId,
    catalogId,
    position: { x, y, z },
    rotationY: 0,
    scale: 1,
    materialOverrides: {},
  });
  const furniture = [
    item("ceiling_lamp", 2.5, 2.5, 1.8),
    item("vase", 2.5, 2.5, 0.75),
    item("table", 2.5, 2.5),
    item("rug", 2.5, 2.5),
    item("sofa", 2.5, 1),
  ];
  return { ...plan, floors: [{ ...floorOf(plan), furniture }] };
}
const get = (plan: Plan, id: string) => floorOf(plan).furniture.find((f) => f.id === id)!;

describe("furniture in the plan editor", () => {
  it("draws rugs below and hanging things above", () => {
    expect(drawnItems(floorOf(furnished()).furniture, byId).map((d) => d.item.id)).toEqual([
      "rug",
      "table",
      "sofa",
      "vase",
      "ceiling_lamp",
    ]);
  });

  it("picks the item on top", () => {
    const drawn = drawnItems(floorOf(furnished()).furniture, byId);
    expect(furnitureAt({ x: 2.5, y: 2.5 }, drawn)).toBe("vase");
    expect(furnitureAt({ x: 2, y: 2.3 }, drawn)).toBe("table");
    expect(furnitureAt({ x: 1.6, y: 3 }, drawn)).toBe("rug");
    expect(furnitureAt({ x: 4.5, y: 3.5 }, drawn)).toBeNull();
  });

  it("moves an item, keeps its back to a near wall and reports collisions", () => {
    const plan = furnished();
    // Wall face at 0.125: the sofa (0.9 deep) stands against it.
    const near = placeFurniture(plan, "sofa", { x: 2, z: 0.7 }, byId);
    expect(near.colliding).toBe(false);
    expect(get(near.plan, "sofa").position.z).toBeCloseTo(0.575, 5);
    const free = placeFurniture(plan, "sofa", { x: 2, z: 0.7 }, byId, false);
    expect(get(free.plan, "sofa").position.z).toBeCloseTo(0.7, 9);
    expect(placeFurniture(plan, "sofa", { x: 2.5, z: 2.4 }, byId).colliding).toBe(true);
    expect(get(plan, "sofa").position).toEqual({ x: 2.5, y: 0, z: 1 });
    expect(floorOf(near.plan).walls).toBe(floorOf(plan).walls);
  });

  it("turns in place unless there is no room for it", () => {
    const plan = furnished();
    const turned = turnFurniture(plan, "table", Math.PI / 2, byId);
    // The sofa in the north leaves 1.05 m, the turned table needs 0.6.
    expect(get(turned.plan, "table").rotationY).toBeCloseTo(Math.PI / 2, 9);
    const stuck = turnFurniture(plan, "sofa", Math.PI / 2, byId);
    expect(stuck.plan).toBe(plan);
    expect(stuck.warnings).toHaveLength(1);
  });

  it("deletes an item but not a locked one", () => {
    const plan = furnished();
    expect(floorOf(deleteFurniture(plan, "vase").plan).furniture).toHaveLength(4);
    get(plan, "vase").locked = true;
    expect(deleteFurniture(plan, "vase").plan).toBe(plan);
  });
});

describe("furnitureSymbol", () => {
  const catalogLike = [
    ["bed_double", "yatak", 1.7, 2.1],
    ["sofa_03", "oturma", 2.7, 0.9],
    ["toilet", "banyo", 0.4, 0.66],
    ["bathtub", "banyo", 1.7, 0.75],
    ["kitchen_hob", "mutfak", 0.6, 0.63],
    ["wardrobe", "depolama", 1.2, 0.64],
    ["round_table", "masa", 1.4, 1.4],
    ["dining_chair", "masa", 0.43, 0.57],
  ] as const;
  const extent = (s: Stroke): [number, number] => {
    if (s.kind === "rect") return [Math.max(-s.x, s.x + s.w), Math.max(-s.y, s.y + s.h)];
    if (s.kind === "ellipse") return [Math.abs(s.x) + s.rx, Math.abs(s.y) + s.ry];
    const xs = s.points.filter((_, i) => i % 2 === 0).map(Math.abs);
    const ys = s.points.filter((_, i) => i % 2 === 1).map(Math.abs);
    return [Math.max(...xs), Math.max(...ys)];
  };
  it.each(catalogLike)("%s stays inside its footprint", (id, category, w, d) => {
    const s = furnitureSymbol({
      id,
      category,
      placement: "floor",
      dimensions: { w, d, h: id === "wardrobe" ? 2.2 : 0.8 },
    });
    expect(s.above).toBe(false);
    for (const stroke of [s.body, ...s.detail]) {
      const [ex, ey] = extent(stroke);
      expect(ex).toBeLessThanOrEqual(w / 2 + 1e-9);
      expect(ey).toBeLessThanOrEqual(d / 2 + 1e-9);
    }
    expect(id === "round_table" ? s.body.kind : "ellipse").toBe("ellipse");
  });
});
