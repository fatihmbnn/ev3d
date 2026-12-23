import {
  findCollisions,
  footprint,
  footprintCorners,
  furnishFloor,
  furnitureObstacles,
  layoutRoom,
  normalizePlan,
  Plan,
  pointInPolygon,
  stretchedSpec,
  type DrawnFurniture,
  type Floor,
  type FurnitureInstance,
  type PlacedItem,
} from "@ev3d/plan-core";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog } from "./catalog";

const root = new URL("../../../../../", import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const catalog = read("apps/web/public/assets/catalog.json") as Catalog;
const byId = new Map(catalog.items.map((i) => [i.id, i]));
const specs = (id: string) => byId.get(id);

const toPlaced = (items: readonly FurnitureInstance[]): PlacedItem[] =>
  items.map((f) => ({
    id: f.id,
    position: f.position,
    rotationY: f.rotationY,
    scale: f.scale,
    spec: stretchedSpec(byId.get(f.catalogId)!, f.stretch),
  }));

const FIXTURES = "tests/fixtures/plans/";
/** One floor per different plan of the synthetic fixture set. */
const floors: [string, Floor][] = [
  ...new Map(
    readdirSync(new URL(FIXTURES, root))
      .filter((f) => f.endsWith(".expected.json"))
      .map((f) => {
        const e = read(FIXTURES + f);
        const { plan } = normalizePlan(
          Plan.parse({
            version: 1,
            id: "t",
            name: f,
            source: { format: "manual", fileName: f },
            settings: {},
            floors: [
              {
                id: "f0",
                name: "Zemin",
                elevation: 0,
                walls: e.plan.walls,
                openings: e.plan.openings,
                rooms: e.plan.rooms.map((r: object, i: number) => ({ id: `r${i}`, ...r })),
                furniture: [],
              },
            ],
          }),
        );
        return [e.variant as string, plan.floors[0]!] as [string, Floor];
      }),
  ),
];

/** Furniture that belongs together may touch: chairs under tables, sofas over nothing. */
const together = (a: string, b: string) => {
  const chair = /chair/;
  const table = /table|desk/;
  return (chair.test(a) && table.test(b)) || (chair.test(b) && table.test(a));
};

describe.each(floors)("automatic layout of %s", (_name, floor) => {
  const items = furnishFloor(floor, [], specs, { fillEmptyRooms: true });
  const placed = toPlaced(items);
  const solids = furnitureObstacles(floor.walls, floor.openings);

  it("furnishes every living room, bedroom, kitchen and bathroom", () => {
    const need: Partial<Record<Floor["rooms"][number]["type"], RegExp>> = {
      living: /^sofa/,
      bedroom: /^bed/,
      kitchen: /^kitchen_sink/,
      bathroom: /^toilet/,
      wc: /^toilet/,
    };
    const missing = floor.rooms.filter((r) => {
      const re = need[r.type];
      return re && !items.some((f) => f.roomId === r.id && re.test(f.catalogId));
    });
    expect(missing.map((r) => `${r.name} (${r.type})`)).toEqual([]);
  });

  it("nothing overlaps furniture or walls", () => {
    const kind = new Map(items.map((f) => [f.id, f.catalogId]));
    const problems = placed.flatMap((p) => {
      const hit = findCollisions(p, placed, solids);
      const a = kind.get(p.id)!;
      return [
        ...hit.furniture
          .filter((o) => !together(a, kind.get(o)!))
          .map((o) => `${a}–${kind.get(o)}`),
        ...hit.walls.map((w) => `${a}–${w}`),
      ];
    });
    expect(problems).toEqual([]);
  });

  it("keeps the doorways free", () => {
    const blocked: string[] = [];
    for (const o of floor.openings) {
      if (o.type === "window") continue;
      const w = floor.walls.find((x) => x.id === o.wallId)!;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      for (const k of [1, -1]) {
        // Just inside the door, where one steps into the room.
        const off = k * (w.thickness / 2 + 0.35);
        const q = {
          x: w.a.x + d.x * o.offset - d.y * off,
          y: w.a.y + d.y * o.offset + d.x * off,
        };
        for (const p of placed) {
          if (p.spec.dimensions.h < 0.05 || p.spec.placement !== "floor") continue;
          if (
            pointInPolygon(q, footprintCorners(footprint(p.position, p.rotationY, p.spec, p.scale)))
          )
            blocked.push(`${o.id}: ${items.find((f) => f.id === p.id)!.catalogId}`);
        }
      }
    }
    expect(blocked).toEqual([]);
  });

  it("leaves furnished rooms alone and adds nothing the second time", () => {
    const again = furnishFloor({ ...floor, furniture: items }, [], specs, { fillEmptyRooms: true });
    expect(again).toEqual([]);
  });
});

describe("furnishing from drawn symbols", () => {
  // 5 × 4 m room, window in the top wall, door at the bottom right.
  const wall = (id: string, ax: number, ay: number, bx: number, by: number) => ({
    id,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thickness: 0.2,
    height: 2.7,
    kind: "exterior" as const,
  });
  const room = (type: Floor["rooms"][number]["type"]) => ({
    id: "r",
    name: "Oda",
    type,
    polygon: [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 4 },
      { x: 0, y: 4 },
    ],
    floorMaterial: "parquet_oak",
    wallMaterial: "paint_white",
  });
  const floorOf = (type: Floor["rooms"][number]["type"], windowAt = 2.5): Floor =>
    ({
      id: "f",
      name: "Zemin",
      elevation: 0,
      walls: [
        wall("n", 0, 0, 5, 0),
        wall("e", 5, 0, 5, 4),
        wall("s", 5, 4, 0, 4),
        wall("w", 0, 4, 0, 0),
      ],
      openings: [
        {
          id: "win",
          wallId: "n",
          type: "window",
          offset: windowAt,
          width: 1.2,
          height: 1.3,
          sill: 0.9,
          swing: "none",
          swingSide: "front",
        },
      ],
      rooms: [room(type)],
      furniture: [],
    }) as unknown as Floor;
  const down = { x: 0, y: 1 };
  const item = (kind: DrawnFurniture["kind"], x: number, y: number, w: number, d: number) => ({
    kind,
    x,
    y,
    front: down,
    w,
    d,
    roomId: "r",
  });
  const ids = (items: FurnitureInstance[]) => items.map((f) => f.catalogId);

  it("fills a counter run: sink and hob where drawn, wall units beside the window only", () => {
    const run = [
      item("counter", 2.5, 0.4, 4.2, 0.6),
      item("sink", 2.5, 0.4, 0.8, 0.5),
      item("hob", 3.9, 0.4, 0.6, 0.5),
    ];
    const out = furnishFloor(floorOf("kitchen"), run, specs, { decorate: false });
    const base = out.filter((f) => /^kitchen_(base|sink|hob)$/.test(f.catalogId));
    const width = base.reduce(
      (s, f) => s + byId.get(f.catalogId)!.dimensions.w * (f.stretch ?? 1),
      0,
    );
    expect(width).toBeCloseTo(4.2, 1);
    expect(base.find((f) => f.catalogId === "kitchen_sink")!.position.x).toBeCloseTo(2.5, 1);
    expect(base.find((f) => f.catalogId === "kitchen_hob")!.position.x).toBeCloseTo(3.9, 1);
    expect(ids(out)).toContain("extractor");
    for (const f of out.filter((f) => /^(kitchen_wall|extractor)$/.test(f.catalogId))) {
      const w = byId.get(f.catalogId)!.dimensions.w * (f.stretch ?? 1);
      expect(f.position.x + w / 2 <= 1.9 || f.position.x - w / 2 >= 3.1).toBe(true);
    }
    // Backs on the wall face (y = 0.1).
    for (const f of base)
      expect(f.position.z - byId.get(f.catalogId)!.dimensions.d / 2).toBeCloseTo(0.1, 1);
  });

  it("fits widths to the drawing and sets the bed against the wall it was drawn at", () => {
    const [bed] = furnishFloor(
      floorOf("bedroom", 0.8),
      [item("bed_double", 2.5, 1.25, 1.8, 2)],
      specs,
      {
        decorate: false,
      },
    );
    const spec = byId.get("bed_double")!;
    expect(spec.dimensions.w * (bed!.stretch ?? 1)).toBeCloseTo(1.8, 1);
    expect(bed!.position.z - spec.dimensions.d / 2).toBeCloseTo(0.105, 2);
    expect(bed!.rotationY).toBeCloseTo(0, 3);
  });

  it("completes the room: TV, bedside lamps, curtains, mirror", () => {
    const living = furnishFloor(floorOf("living"), [item("tv_unit", 1, 0.3, 1.8, 0.4)], specs);
    const tv = living.find((f) => f.catalogId === "tv_flat")!;
    expect(tv.position.y).toBeCloseTo(byId.get("tv_unit")!.dimensions.h, 2);
    expect(ids(living).filter((i) => i === "curtain").length).toBeGreaterThan(0);
    const bath = furnishFloor(floorOf("bathroom"), [item("basin", 4.4, 0.32, 0.6, 0.45)], specs);
    expect(ids(bath)).toEqual(expect.arrayContaining(["bathroom_sink", "mirror_round"]));
    expect(ids(bath)).not.toContain("curtain");
  });

  it("keeps unknown catalogs harmless", () => {
    expect(
      furnishFloor(floorOf("living"), [item("sofa", 2, 0.6, 2.2, 0.9)], () => undefined),
    ).toEqual([]);
  });

  it("halls and stores stay empty", () => {
    expect(layoutRoom(room("hall") as never, floorOf("hall"))).toEqual([]);
  });
});
