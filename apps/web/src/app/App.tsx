import { normalizePlan, type Plan } from "@ev3d/plan-core";
import { lazy, Suspense, useEffect, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { CatalogPanel } from "@/features/furniture/CatalogPanel";
import { FurniturePanel } from "@/features/furniture/FurniturePanel";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { CATALOG_DRAG_TYPE, placeFromCatalog } from "@/features/furniture/placement";
import { useFurnitureShortcuts } from "@/features/furniture/useFurnitureShortcuts";
import { loadDraft, saveDraft } from "@/features/plan-editor/model/draft";
import { isCameraPreset } from "@/features/viewer/cameraPresets";
import { ModeSwitcher } from "@/features/viewer/ModeSwitcher";
import { FpsReadout } from "@/features/viewer/FpsMeter";
import { SceneControls } from "@/features/viewer/SceneControls";
import { Viewer } from "@/features/viewer/Viewer";
import { WalkHud } from "@/features/viewer/WalkHud";
import { useViewerStore } from "@/store/viewerStore";
import { applySceneParams } from "./sceneParams";
import { HomeScreen } from "./HomeScreen";

import { parseRoute, routeSearch, type Route } from "./route";
import { SAMPLES, sampleFromUrl, usePlan } from "./usePlan";

// The import pipeline (worker, OCR, ONNX) loads only when a file is chosen.
const ImportScreen = lazy(() =>
  import("@/features/import/ImportScreen").then((m) => ({ default: m.ImportScreen })),
);
// Konva and the editor load only when the 2D editor opens.
const EditorScreen = lazy(() =>
  import("@/features/plan-editor/EditorScreen").then((m) => ({ default: m.EditorScreen })),
);

// ?time=13&quality=medium: deterministic lighting for visual QA and shared links.
applySceneParams(window.location.search);
// The top-down preset is the kuşbakışı mode, not an orbit pose.
if (new URLSearchParams(window.location.search).get("cam") === "kusbakisi") {
  useViewerStore.getState().setMode("top");
}

type PlanState = ReturnType<typeof usePlan>;

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const [importFile, setImportFile] = useState<File | null>(null);
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const go = (next: Route) => {
    // QA mode only applies to the page opened with `?qa=1` (see routeSearch).
    useViewerStore.getState().setFlags({ qa: false });
    window.history.pushState(
      null,
      "",
      `${window.location.pathname}${routeSearch(next, window.location.search)}`,
    );
    setRoute(next);
  };

  if (importFile) {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Yükleniyor…</p>}>
        <ImportScreen
          file={importFile}
          onDone={(target) => {
            setImportFile(null);
            go(
              target === "viewer"
                ? { screen: "viewer", source: "draft" }
                : { screen: "editor", source: "draft" },
            );
          }}
          onCancel={() => setImportFile(null)}
        />
      </Suspense>
    );
  }
  if (route.screen === "home") {
    return (
      <HomeScreen
        hasDraft={loadDraft() !== null}
        onNew={() => go({ screen: "editor", source: "new" })}
        onDraft={() => go({ screen: "editor", source: "draft" })}
        onSample={() => go({ screen: "editor", source: "sample" })}
        onSample3D={() => go({ screen: "viewer", source: "sample", sample: "2+1-esyali" })}
        onFile={setImportFile}
      />
    );
  }
  if (route.screen === "editor") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Editör yükleniyor…</p>}>
        <EditorScreen
          source={route.source}
          sampleUrl={SAMPLES["2+1"]!}
          onOpen3D={() => go({ screen: "viewer", source: "draft" })}
          onHome={() => go({ screen: "home" })}
        />
      </Suspense>
    );
  }
  const onEdit = () =>
    go({ screen: "editor", source: route.source === "draft" ? "draft" : "sample" });
  return route.source === "draft" ? (
    <DraftViewer onEdit={onEdit} onHome={() => go({ screen: "home" })} />
  ) : (
    <SampleViewer onEdit={onEdit} onHome={() => go({ screen: "home" })} />
  );
}

interface ViewerProps {
  onEdit: () => void;
  onHome: () => void;
}

function SampleViewer(props: ViewerProps) {
  const state = usePlan(sampleFromUrl(window.location.search));
  return <ViewerScreen state={state} {...props} persist={false} />;
}

function DraftViewer(props: ViewerProps) {
  const [state] = useState<PlanState>(() => {
    const draft: Plan | null = loadDraft();
    if (!draft) return { status: "error", message: "Kayıtlı taslak bulunamadı." };
    const { plan, warnings } = normalizePlan(draft);
    return { status: "ready", plan, warnings };
  });
  return <ViewerScreen state={state} {...props} persist />;
}

function ViewerScreen({
  state,
  onEdit,
  onHome,
  persist,
}: ViewerProps & { state: PlanState; persist: boolean }) {
  const cam = new URLSearchParams(window.location.search).get("cam");
  const mode = useViewerStore((s) => s.mode);
  const qa = useViewerStore((s) => s.qa);
  const stats = useViewerStore((s) => s.stats);
  const catalogOpen = useFurnitureStore((s) => s.catalogOpen);
  const setCatalogOpen = useFurnitureStore((s) => s.setCatalogOpen);
  const plan = state.status === "ready" ? state.plan : null;

  // Furniture of floor 0 lives in its own undoable store; drafts are saved after every change.
  useEffect(() => {
    if (!plan) return;
    useFurnitureStore.getState().load(
      plan.floors[0]!.furniture,
      persist
        ? (furniture) =>
            saveDraft({
              ...plan,
              floors: plan.floors.map((f, i) => (i === 0 ? { ...f, furniture } : f)),
            })
        : undefined,
    );
  }, [plan, persist]);
  const editing = mode !== "walk" && !qa;
  useFurnitureShortcuts(editing && !!plan);

  const onDragOver = (e: DragEvent) => {
    if (editing && e.dataTransfer.types.includes(CATALOG_DRAG_TYPE)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };
  const onDrop = (e: DragEvent) => {
    const id = e.dataTransfer.getData(CATALOG_DRAG_TYPE);
    if (!editing || !id) return;
    e.preventDefault();
    placeFromCatalog(id, { clientX: e.clientX, clientY: e.clientY });
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold">
            <button type="button" onClick={onHome}>
              EV3D
            </button>
          </h1>
          {state.status === "ready" && (
            <span className="text-sm text-muted-foreground">{state.plan.name}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {state.status === "ready" && editing && (
            <Button
              size="sm"
              variant={catalogOpen ? "default" : "outline"}
              onClick={() => setCatalogOpen(!catalogOpen)}
              aria-pressed={catalogOpen}
              data-testid="toggle-catalog"
            >
              Eşyalar
            </Button>
          )}
          {state.status === "ready" && <ModeSwitcher />}
          {!(state.status === "ready" && state.plan.source.model) && (
            <Button size="sm" variant="outline" onClick={onEdit}>
              2D'de düzenle
            </Button>
          )}
        </div>
      </header>
      <main className="relative min-h-0 flex-1" onDragOver={onDragOver} onDrop={onDrop}>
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
            {editing && catalogOpen && <CatalogPanel />}
            {editing && <FurniturePanel />}
            {mode !== "walk" && state.warnings.length > 0 && (
              <ul className="absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-amber-50 p-2 text-xs text-amber-900 shadow">
                {state.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {mode !== "walk" && !qa && (
              <SceneControls planTimeOfDay={state.plan.settings.timeOfDay} />
            )}
            {stats && <FpsReadout />}
            {mode !== "walk" && !qa && (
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
