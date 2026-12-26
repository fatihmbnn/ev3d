import type { Floor } from "@ev3d/plan-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadCatalog, type Catalog } from "@/features/furniture/catalog";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import {
  currentStyle,
  DECOR_STYLES,
  styledFinishes,
  styledFurniture,
  withFinishes,
  type DecorStyle,
} from "./decor";
import { t } from "@/i18n";

/** "Stil": floors, walls, fabrics and cabinets of the whole house in one click (undo: Ctrl+Z). */
export function DecorMenu({ floor }: { floor: Floor }) {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const items = useFurnitureStore((s) => s.history.present);
  const finishes = useFurnitureStore((s) => s.finishes);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadCatalog()
      .then((c) => alive && setCatalog(c))
      .catch((e: unknown) => console.warn("Katalog yüklenemedi:", e));
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => {
      alive = false;
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const byId = useMemo(() => new Map(catalog?.items.map((i) => [i.id, i])), [catalog]);
  const active = useMemo(
    () => (open && catalog ? currentStyle(withFinishes(floor, finishes), items, byId) : null),
    [open, catalog, floor, finishes, items, byId],
  );
  const apply = (style: DecorStyle) =>
    useFurnitureStore
      .getState()
      .restyle(styledFurniture(items, byId, style), styledFinishes(floor.rooms, style));

  return (
    <div className="relative" ref={box}>
      <Button
        size="sm"
        variant={open ? "on" : "ghost"}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="decor-menu"
      >
        {t("Stil")}
      </Button>
      {open && (
        <div
          className="board board-panel menu-in absolute right-0 z-20 mt-2 w-80 p-1.5 max-lg:fixed max-lg:right-2 max-lg:max-h-[calc(100dvh-8rem)] max-lg:overflow-y-auto"
          role="menu"
          aria-label={t("Dekor stilleri")}
        >
          {DECOR_STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={active === s.id}
              disabled={!catalog || active === s.id}
              onClick={() => apply(s)}
              className="flex w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-muted aria-checked:bg-muted"
              data-testid={`decor-${s.id}`}
            >
              <span className="grid size-12 shrink-0 grid-cols-2 overflow-hidden rounded-sm">
                {s.colors.map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </span>
              <span>
                <span className="block text-sm font-semibold">
                  {t(s.name)}
                  {active === s.id && " ✓"}
                </span>
                <span className="block text-xs text-muted-foreground">{t(s.about)}</span>
              </span>
            </button>
          ))}
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {t("Zeminler, duvarlar, kumaşlar ve dolaplar birlikte değişir. Geri al: Ctrl+Z")}
          </p>
        </div>
      )}
    </div>
  );
}
