import { useEffect, useMemo, useState } from "react";
import { catalogNow, loadCatalog } from "@/features/furniture/catalog";
import type { SpecById } from "./model/furniture";

const NONE: SpecById = new Map();

/** The furniture catalog by id; empty until it has been loaded. */
export function useCatalog(): SpecById {
  const [catalog, setCatalog] = useState(catalogNow);
  useEffect(() => {
    if (catalog) return;
    let alive = true;
    loadCatalog()
      .then((c) => alive && setCatalog(c))
      .catch((err: unknown) => console.warn("Katalog yüklenemedi:", err));
    return () => {
      alive = false;
    };
  }, [catalog]);
  return useMemo(() => (catalog ? new Map(catalog.items.map((i) => [i.id, i])) : NONE), [catalog]);
}
