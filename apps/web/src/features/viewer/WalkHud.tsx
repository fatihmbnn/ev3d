import { Button } from "@/components/ui/button";
import { isTouchDevice, useViewerStore } from "@/store/viewerStore";
import { TouchControls } from "./controls/TouchControls";

/** Walk mode overlay: crosshair and exit hint (desktop) or touch controls (mobile). */
export function WalkHud() {
  const ready = useViewerStore((s) => s.walkReady);
  const setMode = useViewerStore((s) => s.setMode);
  const touch = isTouchDevice();

  return (
    <div className="pointer-events-none absolute inset-0" data-walk-ready={ready}>
      {touch && ready && (
        <div className="pointer-events-auto absolute inset-0">
          <TouchControls />
        </div>
      )}
      <div className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-white shadow ring-1 ring-black/40" />
      {touch ? (
        <Button
          size="sm"
          variant="secondary"
          className="pointer-events-auto absolute top-2 right-2"
          onClick={() => setMode("orbit")}
        >
          Çık
        </Button>
      ) : (
        <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/50 px-2 py-1 text-xs text-white">
          ESC: çık
        </p>
      )}
    </div>
  );
}
