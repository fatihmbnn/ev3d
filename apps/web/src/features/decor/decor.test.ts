import type { Floor, FurnitureInstance, Room } from "@ev3d/plan-core";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog } from "../furniture/catalog";
import { FLOOR_NAMES, WALL_NAMES } from "../viewer/house/finishes";
import {
  currentStyle,
  DECOR_STYLES,
  roleOf,
  styledFinishes,
  styledFurniture,
  withFinishes,
} from "./decor";

const file = [
  "apps/web/public/assets/catalog.json",
  "public/assets/catalog.json",
  "../../apps/web/public/assets/catalog.json",
];
const read = () => {
  for (const f of file)
    try {
      return JSON.parse(readFileSync(f, "utf8")) as Catalog;
    } catch {
      // Tests run from the repository root or from the package.
    }
  throw new Error("catalog.json not found");
};
const catalog = read();
const byId = new Map(catalog.items.map((i) => [i.id, i]));
const everything = catalog.items.map(
  (i) =>
    ({ id: `f-${i.id}`, catalogId: i.id, materialOverrides: {} }) as unknown as FurnitureInstance,
);
const rooms = (["living", "bedroom", "kitchen", "bathroom", "wc", "balcony", "hall"] as const).map(
  (type) => ({ id: type, type, floorMaterial: "carpet", wallMaterial: "paint_white" }) as Room,
);
const floor = { rooms } as Floor;
const style = (id: string) => DECOR_STYLES.find((s) => s.id === id)!;

describe("decor styles", () => {
  it.each(DECOR_STYLES.map((s) => [s.id]))(
    "%s only uses finishes and materials there are",
    (id) => {
      const s = style(id);
      for (const f of Object.values(s.rooms)) {
        expect(FLOOR_NAMES).toHaveProperty(f.floorMaterial);
        expect(WALL_NAMES).toHaveProperty(f.wallMaterial);
      }
      for (const ids of Object.values(s.materials))
        for (const m of ids) expect(catalog.materials).toHaveProperty(m);
      // Every material named for a role is taken by at least one item with that role.
      for (const [role, ids] of Object.entries(s.materials)) {
        const offered = catalog.items.flatMap((i) =>
          Object.entries(i.materialSlots)
            .filter(([slot, o]) => roleOf(i, slot, o) === role)
            .flatMap(([, o]) => o),
        );
        for (const m of ids) expect(offered, role).toContain(m);
      }
    },
  );

  it("dresses furniture by what its parts are", () => {
    const dark = new Map(
      styledFurniture(everything, byId, style("koyu-modern")).map((f) => [
        f.catalogId,
        f.materialOverrides,
      ]),
    );
    expect(dark.get("sofa_modern")).toEqual({ kumas: "kumas_lacivert" });
    expect(dark.get("chair_oak")).toEqual({ kumas: "kumas_gri" });
    expect(dark.get("kitchen_base")).toEqual({ govde: "lake_antrasit" });
    expect(dark.get("wardrobe_oak")).toEqual({ govde_ahsap: "ahsap_ceviz", kapi: "lake_antrasit" });
    expect(dark.get("bed_double")).toEqual({ baslik: "kumas_gri", nevresim: "keten_beyaz" });
    expect(dark.get("toilet")).toEqual({});
  });

  it("gives rooms finishes by type and is recognised afterwards", () => {
    for (const s of DECOR_STYLES) {
      const dressed = withFinishes(floor, styledFinishes(rooms, s));
      const items = styledFurniture(everything, byId, s);
      expect(currentStyle(dressed, items, byId)).toBe(s.id);
    }
    const nordic = withFinishes(floor, styledFinishes(rooms, style("iskandinav")));
    expect(nordic.rooms.find((r) => r.id === "bathroom")!.wallMaterial).toBe("tile_white");
    expect(currentStyle(floor, everything, byId)).toBeNull();
  });

  it("goes back to the models' own colours and keeps what does not change", () => {
    const dark = styledFurniture(everything, byId, style("koyu-modern"));
    const back = styledFurniture(dark, byId, style("varsayilan"));
    expect(back.every((f) => Object.keys(f.materialOverrides).length === 0)).toBe(true);
    expect(styledFurniture(back, byId, style("varsayilan"))[0]).toBe(back[0]);
    expect(withFinishes(floor, null)).toBe(floor);
    const same = withFinishes(floor, styledFinishes(rooms, style("iskandinav")));
    expect(withFinishes(same, styledFinishes(rooms, style("iskandinav")))).toBe(same);
  });
});
