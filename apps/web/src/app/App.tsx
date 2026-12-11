import { Button } from "@/components/ui/button";
import { isCameraPreset } from "@/features/viewer/cameraPresets";
import { ModeSwitcher } from "@/features/viewer/ModeSwitcher";
import { Viewer } from "@/features/viewer/Viewer";
import { WalkHud } from "@/features/viewer/WalkHud";
import { useViewerStore } from "@/store/viewerStore";
import { sampleFromUrl, usePlan } from "./usePlan";

export function App() {
  const state = usePlan(sampleFromUrl(window.location.search));
  const cam = new URLSearchParams(window.location.search).get("cam");
  const mode = useViewerStore((s) => s.mode);

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold">EV3D</h1>
          {state.status === "ready" && (
            <span className="text-sm text-muted-foreground">{state.plan.name}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {state.status === "ready" && <ModeSwitcher />}
          <Button size="sm" variant="outline" disabled>
            Planını yükle
          </Button>
        </div>
      </header>
      <main className="relative min-h-0 flex-1">
        {state.status === "loading" && (
          <p className="p-4 text-sm text-muted-foreground">Plan yükleniyor…</p>
        )}
        {state.status === "error" && (
          <p className="p-4 text-sm text-destructive" role="alert">
            {state.message}
          </p>
        )}
        {state.status === "ready" && (
          <>
            <Viewer plan={state.plan} cameraPreset={isCameraPreset(cam) ? cam : undefined} />
            {mode === "walk" && <WalkHud />}
            {mode !== "walk" && state.warnings.length > 0 && (
              <ul className="absolute top-2 left-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900 shadow">
                {state.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {mode !== "walk" && (
              <p className="pointer-events-none absolute bottom-2 left-2 text-xs text-muted-foreground">
                {mode === "top"
                  ? "Sürükle: kaydır · Tekerlek: yakınlaştır"
                  : "Sol tık: döndür · Sağ tık: kaydır · Tekerlek: yakınlaştır"}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
