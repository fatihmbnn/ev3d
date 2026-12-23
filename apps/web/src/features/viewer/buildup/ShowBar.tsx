import { useEffect } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useViewerStore } from "@/store/viewerStore";
import { playBuildup, stopShow } from "./buildup";

/** Starts the build-up from the maket view, and ends a running show. */
export function ShowBar({ model }: { model: boolean }) {
  const mode = useViewerStore((s) => s.mode);
  const show = useViewerStore((s) => s.show);

  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stopShow();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  if (mode === "walk") return null;
  return (
    <div
      className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2"
      data-testid="show-bar"
      data-show={show ?? "none"}
    >
      {show ? (
        <Button size="sm" variant="secondary" onClick={stopShow} data-testid="skip-show">
          Geç
        </Button>
      ) : (
        !model && (
          <Button
            size="sm"
            variant="secondary"
            className="shadow"
            onClick={playBuildup}
            data-testid="play-buildup"
          >
            <Play aria-hidden /> Kurulumu izle
          </Button>
        )
      )}
    </div>
  );
}
