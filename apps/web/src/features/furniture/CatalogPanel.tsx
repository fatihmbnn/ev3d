import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadCatalog, searchCatalog, type Catalog } from "./catalog";
import { useFurnitureStore } from "./furnitureStore";
import { LicensesDialog } from "./LicensesDialog";
import { CATALOG_DRAG_TYPE, furnishEmptyRooms, placeFromCatalog } from "./placement";
import { decimal as fmt, t } from "@/i18n";

/** Left panel: category tabs, search and thumbnails (doc §9). Click adds, drag drops. */
export function CatalogPanel() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [licenses, setLicenses] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const setOpen = useFurnitureStore((s) => s.setCatalogOpen);

  useEffect(() => {
    loadCatalog()
      .then(setCatalog)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  const items = useMemo(
    () => (catalog ? searchCatalog(catalog.items, query, category) : []),
    [catalog, query, category],
  );

  return (
    <aside
      className="board-panel absolute top-2 bottom-11 left-2 flex w-72 flex-col text-sm"
      aria-label={t("Eşya kataloğu")}
      data-testid="catalog-panel"
    >
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="font-display text-2xl leading-none font-extrabold">{t("Eşya kataloğu")}</h2>
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setOpen(false)}>
          {t("Kapat")}
        </Button>
      </div>
      <div className="flex flex-col gap-3 p-3">
        <input
          type="search"
          placeholder={t("Ara: kanepe, masa, lamba…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2.5 text-sm placeholder:text-muted-foreground"
          aria-label={t("Katalogda ara")}
        />
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("Kategoriler")}>
          <CategoryTab active={!category} onClick={() => setCategory(undefined)}>
            {t("Tümü")}
          </CategoryTab>
          {catalog &&
            Object.entries(catalog.categories).map(([id, label]) => (
              <CategoryTab key={id} active={category === id} onClick={() => setCategory(id)}>
                {t(label)}
              </CategoryTab>
            ))}
        </div>
      </div>
      <div className="flex flex-col gap-1 border-b px-3 pb-4">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const n = furnishEmptyRooms();
            setNote(
              n === null
                ? "3D görünüm yükleniyor, birazdan tekrar dene."
                : n
                  ? `${n} eşya eklendi. Geri almak için Ctrl+Z.`
                  : "Döşenecek boş oda yok.",
            );
          }}
          title={t(
            "Eşyası olmayan ya da yatak, koltuk gibi ana eşyası eksik odaları türüne göre döşer",
          )}
          data-testid="furnish-empty"
        >
          {t("Boş odaları döşe")}
        </Button>
        {note && (
          <p className="text-xs text-muted-foreground" role="status">
            {t(note)}
          </p>
        )}
      </div>
      {error && <p className="p-3 text-destructive">{t(error)}</p>}
      <ul className="grid min-h-0 flex-1 grid-cols-2 content-start gap-x-2 gap-y-3 overflow-y-auto p-3">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(CATALOG_DRAG_TYPE, item.id);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => placeFromCatalog(item.id)}
              className="flex w-full flex-col items-center gap-1.5 rounded-md text-left text-xs hover:[&_img]:bg-accent"
              title={`${t(item.name)} · ${fmt(item.dimensions.w)} × ${fmt(item.dimensions.d)} × ${fmt(item.dimensions.h)} m`}
              data-testid={`catalog-item-${item.id}`}
            >
              <img
                src={item.thumbnail}
                alt=""
                width={128}
                height={128}
                loading="lazy"
                draggable={false}
                className="aspect-square w-full rounded-md bg-muted object-contain p-1 transition-colors duration-100"
              />
              <span className="line-clamp-2 w-full leading-tight font-medium">{t(item.name)}</span>
            </button>
          </li>
        ))}
        {catalog && !items.length && (
          <li className="col-span-2 p-2 text-muted-foreground">{t("Sonuç yok.")}</li>
        )}
      </ul>
      <p className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
        <span>{t("Tıkla: ortaya ekle · Sürükle: yere bırak")}</span>
        <button type="button" className="underline" onClick={() => setLicenses(true)}>
          {t("Lisanslar")}
        </button>
      </p>
      {licenses && <LicensesDialog onClose={() => setLicenses(false)} />}
    </aside>
  );
}

function CategoryTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`rounded-sm px-2 py-1 text-xs font-semibold ${active ? "bg-foreground text-background" : "bg-muted hover:bg-accent"}`}
    >
      {children}
    </button>
  );
}
