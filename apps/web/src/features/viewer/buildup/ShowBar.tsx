import type { Plan } from "@ev3d/plan-core";
import { Footprints, Play } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useVideo } from "@/features/export/video";
import { useViewerStore } from "@/store/viewerStore";
import { playTour, useTourRoom } from "../tour/tour";
import { playBuildup, stopShow } from "./buildup";
import { t } from "@/i18n";

/** Starts the build-up and the room tour from the maket view, and ends a running show. */
export function ShowBar({ plan }: { plan: Plan }) {
  const mode = useViewerStore((s) => s.mode);
  const show = useViewerStore((s) => s.show);
  const room = useTourRoom((s) => s.name);
  const { progress, error } = useVideo();

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopShow();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  if (mode === "walk" && !show) return null;
  return (
    <div
      className="absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2"
      data-testid="show-bar"
      data-show={show ?? "none"}
    >
      {show === "tour" && room && (
        <p
          className="rounded-md bg-mat/90 px-4 py-2 font-display text-2xl leading-none font-bold text-white"
          role="status"
        >
          {t(room)}
        </p>
      )}
      {error && !show && (
        <p className="rounded bg-background px-3 py-1.5 text-xs text-destructive" role="alert">
          {t(error)}
        </p>
      )}
      <div className="flex items-center gap-3">
        {show ? (
          <>
            {progress !== null && (
              <p
                className="flex items-center gap-1.5 rounded-md bg-mat/90 px-3 py-1.5 text-xs text-white tabular-nums"
                data-testid="recording"
              >
                <span className="size-2 rounded-full bg-red-500" aria-hidden />
                {t(`Kaydediliyor %${Math.round(progress * 100)}`)}
              </p>
            )}
            <Button size="sm" variant="secondary" onClick={stopShow} data-testid="skip-show">
              {progress === null ? t("Geç") : t("Vazgeç")}
            </Button>
          </>
        ) : (
          !plan.source.model && (
            <>
              <Button
                size="sm"
                variant="secondary"
                className="bg-background px-4 shadow-[0_3px_0_var(--edge)]"
                onClick={playBuildup}
                data-testid="play-buildup"
              >
                <Play aria-hidden /> {t("Kurulumu izle")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="bg-background px-4 shadow-[0_3px_0_var(--edge)]"
                onClick={() => void playTour(plan.floors[0]!)}
                data-testid="play-tour"
              >
                <Footprints aria-hidden /> {t("Evi gezdir")}
              </Button>
            </>
          )
        )}
      </div>
    </div>
  );
}
