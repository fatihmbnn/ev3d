import type { FurnitureSpec, Placement } from "@ev3d/plan-core";

/** Entry of public/assets/catalog.json (written by tools/assets/build_furniture.mjs). */
export interface CatalogItem extends FurnitureSpec {
  id: string;
  name: string;
  category: string;
  tags: string[];
  model: string;
  thumbnail: string;
  placement: Placement;
  snapToWall: boolean;
  /** Slot (GLB material name) → allowed material ids; the model's own material is the default. */
  materialSlots: Record<string, string[]>;
  triangles: number;
  bytes: number;
  license: string;
  source: string;
  authors: string[];
}

export interface CatalogMaterial {
  name: string;
  color: string;
  /** Multiplies the model's own texture instead of replacing it. */
  tint?: boolean;
  roughness?: number;
  metalness?: number;
}

export interface Catalog {
  version: 1;
  categories: Record<string, string>;
  materials: Record<string, CatalogMaterial>;
  items: CatalogItem[];
}

export const CATALOG_URL = "/assets/catalog.json";

let catalog: Promise<Catalog> | null = null;
let loaded: Catalog | null = null;

/** The catalog if it has been loaded already. */
export const catalogNow = () => loaded;

export function loadCatalog(): Promise<Catalog> {
  catalog ??= fetch(CATALOG_URL).then((r) => {
    if (!r.ok) throw new Error(`Katalog yüklenemedi (${r.status})`);
    return r.json() as Promise<Catalog>;
  });
  void catalog.then((c) => (loaded = c)).catch(() => undefined);
  return catalog;
}

/** Text search over name, category and tags (Turkish-insensitive case). */
export function searchCatalog(items: readonly CatalogItem[], query: string, category?: string) {
  const q = query.trim().toLocaleLowerCase("tr");
  return items.filter(
    (i) =>
      (!category || i.category === category) &&
      (!q ||
        i.name.toLocaleLowerCase("tr").includes(q) ||
        i.tags.some((t) => t.toLocaleLowerCase("tr").includes(q))),
  );
}
