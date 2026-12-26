import { Button } from "@/components/ui/button";
import { isTouchDevice, useViewerStore } from "@/store/viewerStore";
import { TouchControls } from "./controls/TouchControls";
import { toggleNearDoor } from "./controls/doorToggle";
import { useDoorHint } from "./house/doors";
import { t } from "@/i18n";

/** Walk mode overlay: crosshair and exit hint (desktop) or touch controls (mobile). */
export function WalkHud() {
  const ready = useViewerStore((s) => s.walkReady);
  const setMode = useViewerStore((s) => s.setMode);
  const touch = isTouchDevice();
  const door = useDoorHint((s) => s.near);

  return (
    <div className="pointer-events-none absolute inset-0" data-walk-ready={ready}>
      {touch && ready && (
        <div className="pointer-events-auto absolute inset-0">
          <TouchControls />
        </div>
      )}
      <div className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-white shadow ring-1 ring-black/40" />
      {ready && door && (
        <button
          type="button"
          tabIndex={-1}
          onClick={toggleNearDoor}
          className={`absolute top-[58%] left-1/2 -translate-x-1/2 rounded-md bg-mat/90 px-3.5 py-2 text-sm font-semibold text-white ${touch ? "pointer-events-auto" : ""}`}
          data-testid="door-hint"
          data-door={door.id}
        >
          {!touch && (
            <kbd className="mr-1.5 rounded-sm bg-primary px-1.5 font-sans text-xs text-primary-foreground">
              E
            </kbd>
          )}
          {door.open ? t("Kapıyı kapat") : t("Kapıyı aç")}
        </button>
      )}
      {touch ? (
        <Button
          size="sm"
          variant="secondary"
          className="pointer-events-auto absolute top-2 right-2"
          onClick={() => setMode("orbit")}
        >
          {t("Çık")}
        </Button>
      ) : (
        <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-md bg-mat/90 px-3 py-1.5 text-xs text-white">
          {t("WASD: yürü · Shift: koş · E: kapı · ESC: çık")}
        </p>
      )}
    </div>
  );
}
