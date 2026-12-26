import { distance, polygonArea, type RoomType } from "@ev3d/plan-core";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FLOOR_NAMES, WALL_NAMES } from "@/features/viewer/house/finishes";
import { useEditorStore, usePlanDoc } from "./editorStore";
import {
  confirmAll,
  deleteOpening,
  deleteWall,
  floorOf,
  scalePlan,
  updateOpening,
  updateRoom,
  updateWall,
  wallLength,
  WALL_THICKNESS,
  type WallKind,
} from "./model/commands";
import { deleteFurniture, turnFurniture } from "./model/furniture";
import { formatArea, formatMeters } from "./model/view";
import { useCatalog } from "./useCatalog";

const ROOM_TYPES: { type: RoomType; label: string }[] = [
  { type: "living", label: "Salon" },
  { type: "kitchen", label: "Mutfak" },
  { type: "bedroom", label: "Yatak odası" },
  { type: "bathroom", label: "Banyo" },
  { type: "wc", label: "WC" },
  { type: "hall", label: "Hol / koridor" },
  { type: "balcony", label: "Balkon" },
  { type: "storage", label: "Depo" },
  { type: "other", label: "Diğer" },
];

const WALL_KIND_LABELS: Record<WallKind, string> = {
  exterior: `Dış (${Math.round(WALL_THICKNESS.exterior * 100)} cm)`,
  interior: `İç (${Math.round(WALL_THICKNESS.interior * 100)} cm)`,
  railing: "Korkuluk",
};

const options = (names: Record<string, string>) =>
  Object.entries(names).map(([value, label]) => ({ value, label }));

/** Sensible floor for a room type (used when the type changes). */
const FLOOR_FOR_TYPE: Partial<Record<RoomType, string>> = {
  kitchen: "tile_white",
  bathroom: "tile_white",
  wc: "tile_white",
  balcony: "deck",
};

const TOOL_HINTS: Record<string, string> = {
  select:
    "Duvar, köşe, kapı/pencere, eşya veya odaya tıkla; sürükleyerek taşı. Boş alanı sürükle: kaydır.",
  wall: "Tıkla-tıkla duvar çiz. Uzunluk için rakam yaz + Enter. Bitir: Esc, çift tık veya sağ tık. Alt: snap kapalı.",
  split: "Bölmek istediğin noktada duvara tıkla.",
  delete: "Silinecek duvara, kapı/pencereye veya eşyaya tıkla.",
  door: "Kapıyı yerleştirmek için duvara tıkla. Sonra Seç aracıyla duvar boyunca kaydırabilirsin.",
  window: "Pencereyi yerleştirmek için duvara tıkla.",
  room: "İsim vermek için odanın içine tıkla.",
  calibrate: "Ölçüsünü bildiğin iki noktaya tıkla, ardından gerçek uzunluğu gir.",
};

/** Right panel: tool help, selected element properties, calibration, background image. */
export function PropertiesPanel() {
  const plan = usePlanDoc();
  const floor = floorOf(plan);
  const tool = useEditorStore((s) => s.tool);
  const wallKind = useEditorStore((s) => s.wallKind);
  const setWallKind = useEditorStore((s) => s.setWallKind);
  const selection = useEditorStore((s) => s.selection);
  const warnings = useEditorStore((s) => s.warnings);
  const apply = useEditorStore((s) => s.apply);
  const select = useEditorStore((s) => s.select);

  const lowWalls = floor.walls.filter((w) => (w.confidence ?? 1) < 0.6).length;
  const wall =
    selection?.kind === "wall" ? floor.walls.find((w) => w.id === selection.id) : undefined;
  const opening =
    selection?.kind === "opening" ? floor.openings.find((o) => o.id === selection.id) : undefined;
  const room =
    selection?.kind === "room" ? floor.rooms.find((r) => r.id === selection.id) : undefined;
  const catalog = useCatalog();
  const showFurniture = useEditorStore((s) => s.showFurniture);
  const item =
    selection?.kind === "furniture"
      ? floor.furniture.find((f) => f.id === selection.id)
      : undefined;
  const spec = item && catalog.get(item.catalogId);

  return (
    <aside
      aria-label="Özellikler"
      className="flex w-76 flex-col gap-5 overflow-y-auto border-l bg-background p-4 text-sm"
    >
      <p className="text-xs text-muted-foreground">{TOOL_HINTS[tool]}</p>

      {tool === "wall" && (
        <Section title="Duvar tipi">
          <div role="group" aria-label="Duvar tipi" className="grid grid-cols-3 gap-1">
            {(["exterior", "interior", "railing"] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={wallKind === k ? "on" : "outline"}
                aria-pressed={wallKind === k}
                onClick={() => setWallKind(k)}
              >
                {WALL_KIND_LABELS[k]}
              </Button>
            ))}
          </div>
        </Section>
      )}

      {tool === "calibrate" && <Calibration />}

      {wall && (
        <Section title="Duvar">
          {(wall.confidence ?? 1) < 0.6 && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-note p-2 text-xs text-note-foreground">
              <span>Otomatik bulundu, emin değilim.</span>
              <Button
                size="sm"
                variant="outline"
                data-testid="confirm-wall"
                onClick={() => apply(updateWall(plan, wall.id, { confidence: 1 }))}
              >
                Doğru
              </Button>
            </div>
          )}
          <NumberField
            label="Uzunluk (m)"
            value={wallLength(wall)}
            min={0.1}
            step={0.05}
            onCommit={(v) => apply(updateWall(plan, wall.id, { length: v }))}
          />
          <NumberField
            label="Kalınlık (cm)"
            value={wall.thickness * 100}
            min={5}
            step={1}
            onCommit={(v) => apply(updateWall(plan, wall.id, { thickness: v / 100 }))}
          />
          <NumberField
            label="Yükseklik (m)"
            value={wall.height}
            min={1}
            step={0.05}
            onCommit={(v) => apply(updateWall(plan, wall.id, { height: v }))}
          />
          <Select
            label="Tip"
            value={wall.kind}
            options={[
              { value: "exterior", label: "Dış duvar" },
              { value: "interior", label: "İç duvar" },
              { value: "railing", label: "Balkon korkuluğu" },
            ]}
            onChange={(v) => apply(updateWall(plan, wall.id, { kind: v as WallKind }))}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              apply(deleteWall(plan, wall.id));
              select(null);
            }}
          >
            Duvarı sil
          </Button>
        </Section>
      )}

      {opening && (
        <Section title={opening.type === "window" ? "Pencere" : "Kapı"}>
          <Select
            label="Tür"
            value={opening.type}
            options={[
              { value: "door", label: "Kapı" },
              { value: "sliding_door", label: "Sürgülü kapı" },
              { value: "balcony_door", label: "Balkon kapısı" },
              { value: "passage", label: "Geçit (kapısız)" },
              { value: "window", label: "Pencere" },
            ]}
            onChange={(v) => {
              const type = v as typeof opening.type;
              const isWindow = type === "window";
              apply(
                updateOpening(plan, opening.id, {
                  type,
                  sill: isWindow ? Math.max(opening.sill, 0.9) : 0,
                  swing:
                    type === "door" || type === "balcony_door"
                      ? opening.swing === "none"
                        ? "left"
                        : opening.swing
                      : "none",
                }),
              );
            }}
          />
          <NumberField
            label="Genişlik (m)"
            value={opening.width}
            min={0.3}
            step={0.05}
            onCommit={(v) => apply(updateOpening(plan, opening.id, { width: v }))}
          />
          <NumberField
            label="Yükseklik (m)"
            value={opening.height}
            min={0.3}
            step={0.05}
            onCommit={(v) => apply(updateOpening(plan, opening.id, { height: v }))}
          />
          {opening.type === "window" && (
            <NumberField
              label="Denizlik (m)"
              value={opening.sill}
              min={0}
              step={0.05}
              onCommit={(v) => apply(updateOpening(plan, opening.id, { sill: v }))}
            />
          )}
          {(opening.type === "door" || opening.type === "balcony_door") && (
            <div className="grid grid-cols-2 gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  apply(
                    updateOpening(plan, opening.id, {
                      swing: opening.swing === "left" ? "right" : "left",
                    }),
                  )
                }
              >
                Menteşeyi çevir
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  apply(
                    updateOpening(plan, opening.id, {
                      swingSide: opening.swingSide === "front" ? "back" : "front",
                    }),
                  )
                }
              >
                Yönü çevir
              </Button>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              apply(deleteOpening(plan, opening.id));
              select(null);
            }}
          >
            Sil
          </Button>
        </Section>
      )}

      {room && (
        <Section title="Oda">
          <TextField
            key={room.id}
            label="İsim"
            value={room.name}
            autoFocus={tool === "room"}
            onCommit={(v) => v.trim() && apply(updateRoom(plan, room.id, { name: v.trim() }))}
          />
          <Select
            label="Tür"
            value={room.type}
            options={ROOM_TYPES.map((t) => ({ value: t.type, label: t.label }))}
            onChange={(v) => {
              const type = v as RoomType;
              const label = ROOM_TYPES.find((t) => t.type === type)!.label;
              const autoName = /^Oda \d+$/.test(room.name);
              apply(
                updateRoom(plan, room.id, {
                  type,
                  floorMaterial: FLOOR_FOR_TYPE[type] ?? "parquet_herringbone",
                  ...(autoName && type !== "other" ? { name: label } : {}),
                }),
              );
            }}
          />
          <Select
            label="Zemin"
            value={room.floorMaterial}
            options={options(FLOOR_NAMES)}
            onChange={(v) => apply(updateRoom(plan, room.id, { floorMaterial: v }))}
          />
          <Select
            label="Duvar"
            value={room.wallMaterial}
            options={options(WALL_NAMES)}
            onChange={(v) => apply(updateRoom(plan, room.id, { wallMaterial: v }))}
          />
          <p className="text-xs text-muted-foreground">
            Alan: {formatArea(Math.abs(polygonArea(room.polygon)))}
          </p>
        </Section>
      )}

      {item && (
        <Section title="Eşya">
          <p className="font-medium">{spec?.name ?? item.catalogId}</p>
          {spec && (
            <p className="text-xs text-muted-foreground">
              {formatMeters(spec.dimensions.w * item.scale * (item.stretch ?? 1))} ×{" "}
              {formatMeters(spec.dimensions.d * item.scale)}
              {item.locked && " · kilitli"}
            </p>
          )}
          <div className="grid grid-cols-2 gap-1">
            {[1, -1].map((side) => (
              <Button
                key={side}
                size="sm"
                variant="outline"
                disabled={item.locked}
                onClick={() => apply(turnFurniture(plan, item.id, (side * Math.PI) / 2, catalog))}
              >
                {side > 0 ? "Sola döndür" : "Sağa döndür"}
              </Button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={item.locked}
            onClick={() => {
              apply(deleteFurniture(plan, item.id));
              select(null);
            }}
          >
            Eşyayı sil
          </Button>
        </Section>
      )}

      {floor.furniture.length > 0 && (
        <Section title="Eşyalar">
          <label className="flex items-center justify-between gap-2 text-xs">
            Planda göster ({floor.furniture.length})
            <input
              type="checkbox"
              checked={showFurniture}
              onChange={(e) => {
                useEditorStore.setState({ showFurniture: e.target.checked });
                if (item) select(null);
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Yeni eşya eklemek ve renk değiştirmek için 3D'ye geç.
          </p>
        </Section>
      )}

      <BackgroundImage />

      <Section title="Plan">
        <p className="text-xs text-muted-foreground">
          {floor.walls.length} duvar · {floor.openings.length} kapı/pencere · {floor.rooms.length}{" "}
          oda
        </p>
        {lowWalls > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-note p-2 text-xs text-note-foreground">
            <span>{lowWalls} sarı duvar kontrol bekliyor.</span>
            <Button
              size="sm"
              variant="outline"
              data-testid="confirm-all"
              onClick={() => apply(confirmAll(plan))}
            >
              Hepsi doğru
            </Button>
          </div>
        )}
        {warnings.length > 0 && (
          <ul role="status" className="rounded-md bg-note p-2 text-xs text-note-foreground">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </Section>
    </aside>
  );
}

function Calibration() {
  const plan = usePlanDoc();
  const points = useEditorStore((s) => s.calibration);
  const setCalibration = useEditorStore((s) => s.setCalibration);
  const apply = useEditorStore((s) => s.apply);
  const measured = points.length === 2 ? distance(points[0]!, points[1]!) : null;
  return (
    <Section title="Ölçek kalibrasyonu">
      {measured === null ? (
        <p className="text-xs text-muted-foreground">
          {points.length === 0 ? "İlk noktaya tıkla." : "İkinci noktaya tıkla."}
        </p>
      ) : (
        <>
          <p className="text-xs">Ölçülen: {formatMeters(measured)}</p>
          <NumberField
            label="Gerçek uzunluk (m)"
            value={measured}
            min={0.05}
            step={0.01}
            autoFocus
            onCommit={(real) => {
              if (measured > 1e-6) apply(scalePlan(plan, real / measured));
              setCalibration([]);
            }}
          />
        </>
      )}
    </Section>
  );
}

function BackgroundImage() {
  const plan = usePlanDoc();
  const apply = useEditorStore((s) => s.apply);
  const opacity = useEditorStore((s) => s.imageOpacity);
  const setOpacity = useEditorStore((s) => s.setImageOpacity);
  const src = plan.source.backgroundImage;
  const t = plan.source.imageTransform ?? { x: 0, y: 0, rotation: 0 };
  const setSource = (patch: Partial<typeof plan.source>) =>
    apply({ plan: { ...plan, source: { ...plan.source, ...patch } }, warnings: [] });

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      // Default 50 px/m until calibrated; the image starts at the plan origin.
      setSource({
        backgroundImage: String(reader.result),
        pixelsPerMeter: plan.source.pixelsPerMeter ?? 50,
        imageTransform: { x: 0, y: 0, rotation: 0 },
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <Section title="Altlık görüntüsü">
      <Button asChild size="sm" variant="outline">
        <label className="cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-ring">
          {src ? "Görüntüyü değiştir" : "Görüntü seç"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Altlık görüntüsü seç"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
      </Button>
      {src && (
        <>
          <label className="flex items-center justify-between gap-2 text-xs">
            Opaklık
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
          </label>
          <NumberField
            label="Döndür (°)"
            value={t.rotation}
            step={0.5}
            onCommit={(v) => setSource({ imageTransform: { ...t, rotation: v } })}
          />
          <NumberField
            label="Kaydır X (m)"
            value={t.x}
            step={0.05}
            onCommit={(v) => setSource({ imageTransform: { ...t, x: v } })}
          />
          <NumberField
            label="Kaydır Y (m)"
            value={t.y}
            step={0.05}
            onCommit={(v) => setSource({ imageTransform: { ...t, y: v } })}
          />
          <NumberField
            label="Piksel / metre"
            value={plan.source.pixelsPerMeter ?? 50}
            min={1}
            step={1}
            onCommit={(v) => setSource({ pixelsPerMeter: v })}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => setSource({ backgroundImage: undefined })}
          >
            Görüntüyü kaldır
          </Button>
        </>
      )}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-xl leading-none font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  min?: number;
  step?: number;
  autoFocus?: boolean;
  onCommit: (v: number) => void;
}) {
  const shown = Number(props.value.toFixed(3)).toString();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft.replace(",", "."));
    setDraft(null);
    if (Number.isFinite(v) && (props.min === undefined || v >= props.min) && v !== props.value)
      props.onCommit(v);
  };
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      {props.label}
      <input
        type="text"
        inputMode="decimal"
        autoFocus={props.autoFocus}
        aria-label={props.label}
        value={draft ?? shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-24 rounded-md border border-input bg-background px-2 text-right tabular-nums"
      />
    </label>
  );
}

function TextField(props: {
  label: string;
  value: string;
  autoFocus?: boolean;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      {props.label}
      <input
        type="text"
        aria-label={props.label}
        autoFocus={props.autoFocus}
        value={draft ?? props.value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-40 rounded-md border border-input bg-background px-2"
      />
    </label>
  );
}

function Select(props: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs">
      {props.label}
      <select
        aria-label={props.label}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="h-8 w-40 rounded-md border border-input bg-background px-1"
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
