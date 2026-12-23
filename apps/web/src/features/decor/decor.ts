import type { Floor, FurnitureInstance, Room, RoomType } from "@ev3d/plan-core";
import type { CatalogItem } from "../furniture/catalog";

export interface RoomFinish {
  floorMaterial: string;
  wallMaterial: string;
}
/** Finishes by room id. */
export type Finishes = Readonly<Record<string, RoomFinish>>;

/** What a colourable part of an item is; a style names its materials per role. */
export type Role =
  | "sofa"
  | "chair"
  | "headboard"
  | "linen"
  | "curtain"
  | "rug"
  | "wood"
  | "front"
  | "kitchen"
  | "upper"
  | "wardrobe"
  | "vanity"
  | "appliance"
  | "metal"
  | "ceramic";

type RoomGroup = "dry" | "bedroom" | "kitchen" | "wet" | "balcony";

export interface DecorStyle {
  id: string;
  name: string;
  about: string;
  /** Floor, wall, fabric and cabinet colour for the menu. */
  colors: readonly [string, string, string, string];
  rooms: Record<RoomGroup, RoomFinish>;
  /** Material ids per role, the first one an item offers wins; missing = the model's own. */
  materials: Partial<Record<Role, readonly string[]>>;
}

const finish = (floorMaterial: string, wallMaterial: string): RoomFinish => ({
  floorMaterial,
  wallMaterial,
});

export const DECOR_STYLES: readonly DecorStyle[] = [
  {
    id: "varsayilan",
    name: "Başlangıç",
    about: "Balıksırtı parke, beyaz duvar, modellerin kendi renkleri",
    colors: ["#b98d60", "#f2efe9", "#e0d9cc", "#7f8c78"],
    rooms: {
      dry: finish("parquet_herringbone", "paint_white"),
      bedroom: finish("parquet_herringbone", "paint_white"),
      kitchen: finish("tile_white", "paint_white"),
      wet: finish("tile_white", "tile_white"),
      balcony: finish("deck", "paint_white"),
    },
    materials: {},
  },
  {
    id: "iskandinav",
    name: "İskandinav",
    about: "Açık ahşap, beyaz ve gri kumaşlar",
    colors: ["#c9a075", "#f2efe9", "#8a8a8f", "#eeeeea"],
    rooms: {
      dry: finish("parquet_oak", "paint_white"),
      bedroom: finish("parquet_oak", "paint_white"),
      kitchen: finish("parquet_oak", "paint_white"),
      wet: finish("tile_dark", "tile_white"),
      balcony: finish("deck", "paint_white"),
    },
    materials: {
      sofa: ["kumas_gri"],
      chair: ["kumas_gri"],
      headboard: ["kumas_gri"],
      linen: ["keten_beyaz"],
      curtain: ["keten_beyaz"],
      rug: ["hali_krem"],
      wood: ["ahsap_acik"],
      front: ["lake_beyaz"],
      kitchen: ["lake_beyaz"],
      upper: ["lake_beyaz"],
      wardrobe: ["lake_beyaz"],
      vanity: ["renk_mese"],
      metal: ["metal_siyah"],
      ceramic: ["seramik_beyaz"],
    },
  },
  {
    id: "sicak-ahsap",
    name: "Sıcak ahşap",
    about: "Ceviz tonları, bej kumaşlar, krem duvar, pirinç",
    colors: ["#b98d60", "#e6d8c0", "#d8c6a5", "#5e4130"],
    rooms: {
      dry: finish("parquet_herringbone", "paint_offwhite"),
      bedroom: finish("parquet_herringbone", "paint_beige"),
      kitchen: finish("marble", "paint_offwhite"),
      wet: finish("marble", "marble"),
      balcony: finish("deck", "paint_offwhite"),
    },
    materials: {
      sofa: ["kumas_bej"],
      chair: ["kumas_bej"],
      headboard: ["kumas_bej"],
      linen: ["kumas_krem"],
      curtain: ["kumas_krem"],
      rug: ["hali_kiremit"],
      wood: ["ahsap_ceviz"],
      front: ["renk_ceviz"],
      kitchen: ["renk_ceviz"],
      upper: ["renk_ceviz"],
      wardrobe: ["renk_ceviz"],
      vanity: ["renk_ceviz"],
      metal: ["metal_pirinc"],
      ceramic: ["seramik_terracotta"],
    },
  },
  {
    id: "koyu-modern",
    name: "Koyu modern",
    about: "Ceviz parke, antrasit dolaplar, gri ve lacivert",
    colors: ["#7a5236", "#85888c", "#28334d", "#3a3c40"],
    rooms: {
      dry: finish("parquet_walnut", "paint_grey"),
      bedroom: finish("parquet_walnut", "paint_charcoal"),
      kitchen: finish("tile_dark", "paint_grey"),
      wet: finish("tile_dark", "tile_white"),
      balcony: finish("tile_grey", "paint_grey"),
    },
    materials: {
      sofa: ["kumas_lacivert"],
      chair: ["kumas_gri"],
      headboard: ["kumas_gri"],
      linen: ["keten_beyaz"],
      curtain: ["kumas_gri"],
      rug: ["hali_gri"],
      wood: ["ahsap_ceviz"],
      front: ["lake_antrasit"],
      kitchen: ["lake_antrasit"],
      upper: ["lake_antrasit"],
      wardrobe: ["lake_antrasit"],
      vanity: ["lake_antrasit"],
      appliance: ["lake_antrasit"],
      metal: ["metal_siyah"],
      ceramic: ["seramik_siyah"],
    },
  },
  {
    id: "dogal-yesil",
    name: "Doğal yeşil",
    about: "Adaçayı duvarlar, yeşil kumaşlar, meşe",
    colors: ["#c9a075", "#c5cdbb", "#5d7457", "#7f8c78"],
    rooms: {
      dry: finish("parquet_oak", "paint_sage"),
      bedroom: finish("parquet_oak", "paint_offwhite"),
      kitchen: finish("parquet_oak", "paint_offwhite"),
      wet: finish("tile_white", "tile_white"),
      balcony: finish("deck", "paint_offwhite"),
    },
    materials: {
      sofa: ["kumas_yesil"],
      chair: ["kumas_krem"],
      headboard: ["kumas_yesil"],
      linen: ["keten_beyaz"],
      curtain: ["keten_beyaz"],
      rug: ["hali_krem"],
      kitchen: ["lake_adacayi"],
      upper: ["lake_beyaz"],
      wardrobe: ["renk_mese"],
      vanity: ["renk_mese"],
      metal: ["metal_pirinc"],
      ceramic: ["seramik_terracotta"],
    },
  },
];

const GROUP: Partial<Record<RoomType, RoomGroup>> = {
  bedroom: "bedroom",
  kitchen: "kitchen",
  bathroom: "wet",
  wc: "wet",
  balcony: "balcony",
};
const groupOf = (type: RoomType): RoomGroup => GROUP[type] ?? "dry";

const SLOT_ROLES: Record<string, Role> = {
  baslik: "headboard",
  nevresim: "linen",
  perde: "curtain",
  hali: "rug",
  govde_ahsap: "wood",
  kapi: "front",
};

/** What a slot of an item is, from its name, the item and the materials it takes. */
export function roleOf(
  item: Pick<CatalogItem, "id" | "category">,
  slot: string,
  offered: readonly string[],
): Role {
  const named = SLOT_ROLES[slot];
  if (named) return named;
  const offers = (prefix: string) => offered.some((id) => id.startsWith(prefix));
  if (offers("metal_")) return "metal";
  if (offers("seramik_")) return "ceramic";
  if (offers("ahsap_")) return "wood";
  if (offers("kumas_")) return item.category === "oturma" ? "sofa" : "chair";
  if (item.id === "kitchen_wall" || item.id === "extractor") return "upper";
  if (item.id.startsWith("kitchen_")) return "kitchen";
  if (item.id.startsWith("wardrobe")) return "wardrobe";
  if (item.id === "bathroom_sink") return "vanity";
  return "appliance";
}

export function styledFinishes(rooms: readonly Room[], style: DecorStyle): Finishes {
  return Object.fromEntries(rooms.map((r) => [r.id, style.rooms[groupOf(r.type)]]));
}

/** The same furniture in the colours of the style. Unchanged items stay the same objects. */
export function styledFurniture(
  items: readonly FurnitureInstance[],
  byId: ReadonlyMap<string, CatalogItem>,
  style: DecorStyle,
): FurnitureInstance[] {
  return items.map((f) => {
    const spec = byId.get(f.catalogId);
    if (!spec) return f;
    const materialOverrides: Record<string, string> = {};
    for (const [slot, offered] of Object.entries(spec.materialSlots)) {
      const wanted = style.materials[roleOf(spec, slot, offered)];
      const id = wanted?.find((w) => offered.includes(w));
      if (id) materialOverrides[slot] = id;
    }
    return sameRecord(materialOverrides, f.materialOverrides) ? f : { ...f, materialOverrides };
  });
}

function sameRecord(a: Record<string, string>, b: Record<string, string>) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/** The floor with other room finishes; the same object when nothing changes. */
export function withFinishes(floor: Floor, finishes: Finishes | null): Floor {
  if (!finishes) return floor;
  const changed = floor.rooms.some((r) => {
    const f = finishes[r.id];
    return f && (f.floorMaterial !== r.floorMaterial || f.wallMaterial !== r.wallMaterial);
  });
  if (!changed) return floor;
  return { ...floor, rooms: floor.rooms.map((r) => ({ ...r, ...finishes[r.id] })) };
}

/** The style a floor and its furniture are in right now, if any. */
export function currentStyle(
  floor: Pick<Floor, "rooms">,
  items: readonly FurnitureInstance[],
  byId: ReadonlyMap<string, CatalogItem>,
): string | null {
  const style = DECOR_STYLES.find((s) => {
    const finishes = styledFinishes(floor.rooms, s);
    return (
      floor.rooms.every((r) => {
        const f = finishes[r.id]!;
        return f.floorMaterial === r.floorMaterial && f.wallMaterial === r.wallMaterial;
      }) && styledFurniture(items, byId, s).every((f, i) => f === items[i])
    );
  });
  return style?.id ?? null;
}
