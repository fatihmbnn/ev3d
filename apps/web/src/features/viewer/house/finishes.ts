/** Room finishes the user can choose from, by material id (see materials.ts). */
export const FLOOR_NAMES: Record<string, string> = {
  parquet_herringbone: "Balıksırtı meşe parke",
  parquet_oak: "Meşe parke",
  deck: "Ahşap deck",
  parquet_walnut: "Ceviz parke",
  tile_white: "Beyaz fayans",
  tile_dark: "Antrasit fayans",
  tile_grey: "Gri taş",
  marble: "Mermer",
  carpet: "Halı",
};

/** Wall paints share the plaster normal/roughness maps; only the colour differs (doc §8.4). */
export const WALL_PAINTS: Record<string, string> = {
  paint_white: "#f2efe9",
  paint_offwhite: "#ece4d6",
  paint_beige: "#dccbb0",
  paint_grey: "#b9bbbd",
  paint_sage: "#c5cdbb",
  paint_charcoal: "#6a6d71",
};

export const WALL_NAMES: Record<string, string> = {
  paint_white: "Beyaz boya",
  paint_offwhite: "Krem boya",
  paint_beige: "Bej boya",
  paint_grey: "Gri boya",
  paint_sage: "Adaçayı boya",
  paint_charcoal: "Antrasit boya",
  tile_white: "Beyaz fayans",
  tile_dark: "Antrasit fayans",
  tile_grey: "Gri taş",
  marble: "Mermer",
};
