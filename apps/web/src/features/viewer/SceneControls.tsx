import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useViewerStore } from "@/store/viewerStore";
import type { WallView } from "./house/wallView";
import { TIME_PRESETS } from "./lighting/sun";
import { isQualityLevel, QUALITY_LABELS, type QualityLevel } from "./quality/qualityProfiles";
import { cn } from "@/lib/utils";

const WALL_VIEW_LABELS: Record<WallView, string> = {
  front: "Öndekiler alçak",
  full: "Tam yükseklik",
  low: "Hepsi alçak",
};

const formatHour = (h: number) => {
  const m = Math.round(h * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Time-of-day and render quality controls (doc §8.2, §8.5). */
export function SceneControls({
  planTimeOfDay,
  hasPaper = false,
  hasWalls = true,
}: {
  planTimeOfDay: number;
  /** The plan came from a drawing that can lie under the model. */
  hasPaper?: boolean;
  /** False for an imported 3D model, whose walls are not known. */
  hasWalls?: boolean;
}) {
  const wallView = useViewerStore((s) => s.wallView);
  const orbit = useViewerStore((s) => s.mode === "orbit");
  const paper = useViewerStore((s) => s.paper);
  const setPaper = useViewerStore((s) => s.setPaper);
  const time = useViewerStore((s) => s.timeOfDay) ?? planTimeOfDay;
  const setTime = useViewerStore((s) => s.setTimeOfDay);
  const quality = useViewerStore((s) => s.quality);
  const auto = useViewerStore((s) => s.autoQuality);
  const setQuality = useViewerStore((s) => s.setQuality);

  /** On a phone the panel would cover the house: it opens from a button there. */
  const [open, setOpen] = useState(false);

  const onQuality = (value: string) => {
    if (value === "auto") setQuality(quality, true);
    else if (isQualityLevel(value)) setQuality(value);
  };

  return (
    <>
      <Button
        size="sm"
        variant={open ? "default" : "secondary"}
        className="absolute right-2 bottom-4 shadow md:hidden"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="Sahne ayarları"
        data-testid="scene-settings"
      >
        <SlidersHorizontal aria-hidden />
      </Button>
      <div
        className={cn(
          "absolute right-2 bottom-2 flex w-64 flex-col gap-2 rounded-md border bg-background/90 p-2 text-xs shadow backdrop-blur max-md:bottom-14",
          !open && "max-md:hidden",
        )}
      >
        <div className="flex items-center justify-between">
          <label htmlFor="time-of-day" className="font-medium">
            Gün saati
          </label>
          <span className="tabular-nums text-muted-foreground" data-testid="time-value">
            {formatHour(time)}
          </span>
        </div>
        <input
          id="time-of-day"
          type="range"
          min={0}
          max={23.75}
          step={0.25}
          value={time}
          onChange={(e) => setTime(Number(e.target.value))}
          className="w-full accent-foreground"
        />
        <div role="group" aria-label="Gün saati hazır ayarları" className="grid grid-cols-4 gap-1">
          {TIME_PRESETS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={Math.abs(time - p.hour) < 0.01 ? "default" : "outline"}
              className="h-7 px-1 text-xs"
              onClick={() => setTime(p.hour)}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="quality" className="font-medium">
            Kalite
          </label>
          <select
            id="quality"
            value={auto ? "auto" : quality}
            onChange={(e) => onQuality(e.target.value)}
            className="h-7 rounded-md border bg-background px-1"
          >
            <option value="auto">Otomatik ({QUALITY_LABELS[quality]})</option>
            {(Object.keys(QUALITY_LABELS) as QualityLevel[]).map((q) => (
              <option key={q} value={q}>
                {QUALITY_LABELS[q]}
              </option>
            ))}
          </select>
        </div>
        {hasWalls && orbit && (
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="wall-view" className="font-medium">
              Duvarlar
            </label>
            <select
              id="wall-view"
              value={wallView}
              onChange={(e) => useViewerStore.setState({ wallView: e.target.value as WallView })}
              className="h-7 rounded-md border bg-background px-1"
            >
              {(Object.keys(WALL_VIEW_LABELS) as WallView[]).map((v) => (
                <option key={v} value={v}>
                  {WALL_VIEW_LABELS[v]}
                </option>
              ))}
            </select>
          </div>
        )}
        {hasPaper && (
          <label className="flex items-center justify-between gap-2 font-medium">
            Modelin altında çizim
            <input
              type="checkbox"
              checked={paper}
              onChange={(e) => setPaper(e.target.checked)}
              className="accent-foreground"
            />
          </label>
        )}
      </div>
    </>
  );
}
