import { wrapAngle } from "@ev3d/plan-core";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadCatalog, type Catalog } from "./catalog";
import { useFurnitureStore } from "./furnitureStore";
import { decimal as fmt, t } from "@/i18n";

const DEG = 180 / Math.PI;

/** Right panel for the selected item: size, materials, numeric pose, duplicate/delete/lock. */
export function FurniturePanel() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  useEffect(() => {
    void loadCatalog().then(setCatalog);
  }, []);
  const selectedId = useFurnitureStore((s) => s.selectedId);
  const item = useFurnitureStore((s) => s.history.present.find((f) => f.id === s.selectedId));
  const { update, remove, duplicate, select } = useFurnitureStore.getState();
  const spec = item && catalog?.items.find((i) => i.id === item.catalogId);
  if (!selectedId || !item || !spec || !catalog) return null;
  const k = item.scale;
  const locked = !!item.locked;

  return (
    <aside
      className="board-panel absolute top-3 right-3 flex max-h-[calc(100%-17rem)] w-72 flex-col gap-4 overflow-y-auto p-3 text-xs"
      aria-label={t("Eşya özellikleri")}
      data-testid="furniture-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2
            className="font-display text-2xl leading-none font-extrabold"
            data-testid="furniture-name"
          >
            {t(spec.name)}
          </h2>
          <p className="text-muted-foreground">
            {fmt(spec.dimensions.w * k * (item.stretch ?? 1))} × {fmt(spec.dimensions.d * k)} ×{" "}
            {fmt(spec.dimensions.h * k)} m
          </p>
        </div>
        <Button size="sm" variant="ghost" className="h-6 px-1.5" onClick={() => select(null)}>
          ✕
        </Button>
      </div>

      {Object.entries(spec.materialSlots).map(([slot, ids]) => (
        <fieldset key={slot} className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-semibold">
            {t(SLOT_LABELS[slot] ?? "Malzeme")}
          </legend>
          <div className="flex flex-wrap gap-2">
            <Swatch
              label={t("Orijinal")}
              color={null}
              active={!item.materialOverrides[slot]}
              onClick={() => {
                const { [slot]: _drop, ...rest } = item.materialOverrides;
                void _drop;
                update(item.id, { materialOverrides: rest });
              }}
            />
            {ids.map((id) => {
              const m = catalog.materials[id];
              if (!m) return null;
              return (
                <Swatch
                  key={id}
                  label={t(m.name)}
                  color={m.color}
                  active={item.materialOverrides[slot] === id}
                  onClick={() =>
                    update(item.id, {
                      materialOverrides: { ...item.materialOverrides, [slot]: id },
                    })
                  }
                  testId={`material-${slot}-${id}`}
                />
              );
            })}
          </div>
        </fieldset>
      ))}

      <div className="grid grid-cols-3 gap-2">
        <NumberField
          label="X (m)"
          value={item.position.x}
          disabled={locked}
          onCommit={(x) => update(item.id, { position: { ...item.position, x } })}
        />
        <NumberField
          label="Z (m)"
          value={item.position.z}
          disabled={locked}
          onCommit={(z) => update(item.id, { position: { ...item.position, z } })}
        />
        <NumberField
          label={t("Açı (°)")}
          value={Math.round(item.rotationY * DEG * 10) / 10}
          disabled={locked}
          step={15}
          onCommit={(deg) => update(item.id, { rotationY: wrapAngle(deg / DEG) })}
          testId="furniture-angle"
        />
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className="h-8 px-1 text-xs"
          onClick={() => duplicate(item.id, spec.dimensions.w * k)}
          title="Ctrl+D"
        >
          {t("Çoğalt")}
        </Button>
        <Button
          size="sm"
          variant={locked ? "on" : "outline"}
          className="h-8 px-1 text-xs"
          onClick={() => update(item.id, { locked: !locked })}
          aria-pressed={locked}
          data-testid="furniture-lock"
        >
          {locked ? t("Kilitli") : t("Kilitle")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 px-1 text-xs text-destructive"
          disabled={locked}
          onClick={() => remove(item.id)}
          title="Del"
        >
          {t("Sil")}
        </Button>
      </div>
      <p className="text-xs leading-snug text-muted-foreground">
        {t(
          "Sürükle: taşı · Halka: döndür (Shift: serbest) · R: 90° · Alt: snap kapalı · Ctrl+Z: geri al",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("Model")}: {t(spec.license)}
        {spec.source.startsWith("http") ? " · Poly Haven" : ""}
      </p>
    </aside>
  );
}

const SLOT_LABELS: Record<string, string> = {
  ana: "Malzeme",
  govde: "Gövde",
  nevresim: "Nevresim",
  kulp: "Kulp",
  govde_ahsap: "Ahşap gövde",
  kapi: "Kapaklar",
  batarya: "Batarya",
  hali: "Renk",
  kumas: "Kumaş",
  perde: "Perde kumaşı",
  baslik: "Başlık kumaşı",
};

function Swatch({
  label,
  color,
  active,
  onClick,
  testId,
}: {
  label: string;
  color: string | null;
  active: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      className={`size-8 rounded-sm ${active ? "ring-3 ring-foreground ring-offset-2" : "ring-1 ring-input"}`}
      style={
        color
          ? { background: color }
          : { background: "conic-gradient(#b08458 0 25%, #8a8a8f 0 50%, #e2d6bd 0 75%, #3b4a6b 0)" }
      }
    />
  );
}

function NumberField({
  label,
  value,
  onCommit,
  disabled,
  step = 0.05,
  testId,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  disabled?: boolean;
  step?: number;
  testId?: string;
}) {
  const shown = String(Math.round(value * 1000) / 1000);
  // While typing, the field holds a draft; otherwise it mirrors the item.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? shown;
  const commit = () => {
    const v = Number(text.replace(",", "."));
    if (Number.isFinite(v) && v !== value) onCommit(v);
    setDraft(null);
  };
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="number"
        step={step}
        value={text}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="h-8 w-full rounded-md border border-input bg-background px-1.5 tabular-nums disabled:opacity-50"
        data-testid={testId}
      />
    </label>
  );
}
