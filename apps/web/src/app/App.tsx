import { normalizePlan, type FurnitureInstance, type Plan } from "@ev3d/plan-core";
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { CatalogPanel } from "@/features/furniture/CatalogPanel";
import { FurniturePanel } from "@/features/furniture/FurniturePanel";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { CATALOG_DRAG_TYPE, placeFromCatalog } from "@/features/furniture/placement";
import { useFurnitureShortcuts } from "@/features/furniture/useFurnitureShortcuts";
import { withFinishes, type Finishes } from "@/features/decor/decor";
import { DecorMenu } from "@/features/decor/DecorMenu";
import { ExportMenu } from "@/features/export/ExportMenu";
import { PhotoPanel } from "@/features/photo/PhotoPanel";
import { captureThumbnail, currentView } from "@/features/projects/capture";
import type { ViewState } from "@/features/projects/repo";
import { SaveStatus } from "@/features/projects/SaveStatus";
import {
  createAutosaver,
  currentProjectId,
  openProject,
  projects,
  startProject,
  type Autosaver,
} from "@/features/projects/store";
import { isCameraPreset, type CameraPose } from "@/features/viewer/cameraPresets";
import { markFresh, playBuildup, stopShow, takeFresh } from "@/features/viewer/buildup/buildup";
import { ShowBar } from "@/features/viewer/buildup/ShowBar";
import { ModeSwitcher } from "@/features/viewer/ModeSwitcher";
import { FpsReadout } from "@/features/viewer/FpsMeter";
import { SceneControls } from "@/features/viewer/SceneControls";
import { Viewer } from "@/features/viewer/Viewer";
import { WalkHud } from "@/features/viewer/WalkHud";
import { useViewerStore } from "@/store/viewerStore";
import { applySceneParams } from "./sceneParams";
import { HomeScreen } from "./HomeScreen";

import { parseRoute, routeSearch, type Route } from "./route";
import { sampleFromUrl, sampleUrl, usePlan } from "./usePlan";
import { LangSwitch } from "@/i18n/LangSwitch";
import { t, useLang } from "@/i18n";

// The import pipeline (worker, OCR, ONNX) loads only when a file is chosen.
const ImportScreen = lazy(() =>
  import("@/features/import/ImportScreen").then((m) => ({ default: m.ImportScreen })),
);
// Konva and the editor load only when the 2D editor opens.
const EditorScreen = lazy(() =>
  import("@/features/plan-editor/EditorScreen").then((m) => ({ default: m.EditorScreen })),
);
const ProjectsScreen = lazy(() =>
  import("@/features/projects/ProjectsScreen").then((m) => ({ default: m.ProjectsScreen })),
);

// ?time=13&quality=medium: deterministic lighting for visual QA and shared links.
applySceneParams(window.location.search);
const initialParams = new URLSearchParams(window.location.search);
// The top-down preset is the kuşbakışı mode, not an orbit pose.
if (initialParams.get("cam") === "kusbakisi") {
  useViewerStore.getState().setMode("top");
}

if (import.meta.env.DEV) {
  // E2E hooks: read the saved projects without going through the UI.
  (window as unknown as Record<string, unknown>).__ev3dProjects = {
    repo: projects,
    current: () => openProject(),
    currentId: currentProjectId,
  };
}

type PlanState =
  | { status: "loading" }
  | { status: "ready"; plan: Plan; warnings: string[] }
  | { status: "error"; message: string };

export function App() {
  // Texts are looked up while rendering: a new language renders every screen again.
  useLang();
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const [importFile, setImportFile] = useState<File | null>(null);
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.search));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = (next: Route, replace = false) => {
    // QA mode only applies to the page opened with `?qa=1` (see routeSearch).
    useViewerStore.getState().setFlags({ qa: false });
    useViewerStore.getState().setPhoto(false);
    stopShow();
    const url = `${window.location.pathname}${routeSearch(next, window.location.search)}`;
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    setRoute(next);
  };
  const go = (next: Route) => navigate(next);
  /** Points the URL at the project shown, so a reload opens the same project. */
  const pin = (next: Route) => {
    const url = `${window.location.pathname}${routeSearch(next, window.location.search)}`;
    window.history.replaceState(null, "", url);
  };

  if (importFile) {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">{t("Yükleniyor…")}</p>}>
        <ImportScreen
          file={importFile}
          onDone={(target, project) => {
            setImportFile(null);
            if (project) markFresh(project);
            go(
              target === "viewer"
                ? { screen: "viewer", source: "draft", project }
                : { screen: "editor", source: "draft", project },
            );
          }}
          onCancel={() => setImportFile(null)}
        />
      </Suspense>
    );
  }
  if (route.screen === "home") {
    return (
      <Home
        onNew={() => go({ screen: "editor", source: "new" })}
        onDraft={() => go({ screen: "viewer", source: "draft" })}
        onProjects={() => go({ screen: "projects" })}
        onSample={() => go({ screen: "editor", source: "sample" })}
        onSample3D={() => go({ screen: "viewer", source: "sample", sample: "2+1-esyali" })}
        onFile={(file) => {
          // A saved project opens as it is; any other file goes through the import pipeline.
          if (!file.name.toLowerCase().endsWith(".ev3d.json")) return setImportFile(file);
          void import("@/features/projects/importProjectFile")
            .then((m) => m.importProjectFile(file))
            .then(({ id }) => go({ screen: "viewer", source: "draft", project: id }))
            .catch((e: unknown) => window.alert(t(e instanceof Error ? e.message : String(e))));
        }}
      />
    );
  }
  if (route.screen === "projects") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">{t("Yükleniyor…")}</p>}>
        <ProjectsScreen
          onOpen={(project, target) =>
            go(
              target === "editor"
                ? { screen: "editor", source: "draft", project }
                : { screen: "viewer", source: "draft", project },
            )
          }
          onNew={() => go({ screen: "editor", source: "new" })}
          onHome={() => go({ screen: "home" })}
        />
      </Suspense>
    );
  }
  if (route.screen === "editor") {
    return (
      <Suspense
        fallback={<p className="p-4 text-sm text-muted-foreground">{t("Editör yükleniyor…")}</p>}
      >
        <EditorScreen
          source={route.source}
          project={route.project}
          sampleUrl={sampleUrl(route.sample ?? "2+1")}
          onProject={(project) => navigate({ screen: "editor", source: "draft", project }, true)}
          onOpen3D={(project) => go({ screen: "viewer", source: "draft", project })}
          onHome={() => go({ screen: "home" })}
        />
      </Suspense>
    );
  }
  if (route.source === "draft") {
    return (
      <ProjectViewer
        key={route.project ?? "current"}
        project={route.project}
        onLoaded={(project) => pin({ screen: "viewer", source: "draft", project })}
        onEdit={(project) => go({ screen: "editor", source: "draft", project })}
        onHome={() => go({ screen: "home" })}
      />
    );
  }
  return (
    <SampleViewer
      onEdit={() => go({ screen: "editor", source: "sample", sample: route.sample })}
      onSavedAs={(project) => go({ screen: "viewer", source: "draft", project })}
      onHome={() => go({ screen: "home" })}
    />
  );
}

function Home(props: {
  onNew: () => void;
  onDraft: () => void;
  onProjects: () => void;
  onSample: () => void;
  onSample3D: () => void;
  onFile: (file: File) => void;
}) {
  const [last, setLast] = useState<{ name: string | null; any: boolean }>({
    name: null,
    any: false,
  });
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const current = await openProject();
      const list = await projects.list();
      if (!cancelled) setLast({ name: current?.meta.name ?? null, any: list.length > 0 });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return <HomeScreen lastProject={last.name} hasProjects={last.any} {...props} />;
}

function SampleViewer(props: {
  onEdit: () => void;
  onSavedAs: (project: string) => void;
  onHome: () => void;
}) {
  const state = usePlan(sampleFromUrl(window.location.search));
  return (
    <ViewerScreen
      state={state}
      onEdit={props.onEdit}
      onHome={props.onHome}
      onSave={async (plan) => {
        // A sample is read-only: "Kaydet" makes it a project of its own.
        const id = await startProject(
          { ...plan, name: `${plan.name} (kopya)` },
          currentView(useViewerStore.getState().rig),
        );
        props.onSavedAs(id);
      }}
    />
  );
}

function ProjectViewer({
  project,
  onLoaded,
  onEdit,
  onHome,
}: {
  project?: string;
  onLoaded: (project: string) => void;
  onEdit: (project: string) => void;
  onHome: () => void;
}) {
  const [state, setState] = useState<PlanState>({ status: "loading" });
  const [session, setSession] = useState<{ id: string; view: ViewState | null } | null>(null);
  const onLoadedRef = useRef(onLoaded);
  // Kept current after each render, so the loading effect below can run only once.
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });

  useEffect(() => {
    let cancelled = false;
    void openProject(project).then((found) => {
      if (cancelled) return;
      if (!found) {
        setState({ status: "error", message: "Kayıtlı proje bulunamadı." });
        return;
      }
      const { plan, warnings } = normalizePlan(found.plan);
      restoreView(found.view);
      setSession({ id: found.meta.id, view: found.view });
      setState({ status: "ready", plan, warnings });
      onLoadedRef.current(found.meta.id);
    });
    return () => {
      cancelled = true;
    };
  }, [project]);

  const initialPose: CameraPose | undefined =
    session?.view?.mode === "orbit"
      ? { position: session.view.position, target: session.view.target }
      : undefined;
  return (
    <ViewerScreen
      state={state}
      projectId={session?.id}
      initialPose={initialPose}
      onEdit={() => session && onEdit(session.id)}
      onHome={onHome}
    />
  );
}

/** Mode and time of day of the saved view; URL parameters (QA) win. */
function restoreView(view: ViewState | null) {
  const s = useViewerStore.getState();
  if (!initialParams.has("cam")) s.setMode(view?.mode ?? "orbit");
  if (view && view.timeOfDay !== null && !initialParams.has("time")) s.setTimeOfDay(view.timeOfDay);
}

/** The plan with the furniture and the decor style as edited in 3D. */
const withEdits = (
  plan: Plan,
  furniture: FurnitureInstance[],
  finishes: Finishes | null,
): Plan => ({
  ...plan,
  floors: plan.floors.map((f, i) => (i === 0 ? { ...withFinishes(f, finishes), furniture } : f)),
});

function ViewerScreen({
  state,
  projectId,
  initialPose,
  onEdit,
  onHome,
  onSave,
}: {
  state: PlanState;
  /** Saved project: changes are written automatically. */
  projectId?: string;
  initialPose?: CameraPose;
  onEdit: () => void;
  onHome: () => void;
  /** "Kaydet" for plans that are not a project yet (samples). */
  onSave?: (plan: Plan) => Promise<void>;
}) {
  const cam = new URLSearchParams(window.location.search).get("cam");
  const mode = useViewerStore((s) => s.mode);
  const qa = useViewerStore((s) => s.qa);
  const stats = useViewerStore((s) => s.stats);
  const photo = useViewerStore((s) => s.photo);
  const show = useViewerStore((s) => s.show);
  const viewVersion = useViewerStore((s) => s.viewVersion);
  const timeOfDay = useViewerStore((s) => s.timeOfDay);
  const catalogOpen = useFurnitureStore((s) => s.catalogOpen);
  const setCatalogOpen = useFurnitureStore((s) => s.setCatalogOpen);
  const plan = state.status === "ready" ? state.plan : null;
  const saver = useRef<Autosaver | null>(null);
  /** The plan with the furniture as edited, for saving and export. */
  const latest = useRef<Plan | null>(plan);

  // One autosaver per project; leaving the screen writes what is pending.
  useEffect(() => {
    if (!projectId) return;
    const s = createAutosaver(projectId);
    saver.current = s;
    return () => {
      saver.current = null;
      void s.dispose();
    };
  }, [projectId]);

  const thumbnail = () => captureThumbnail();

  // Furniture of floor 0 lives in its own undoable store; every committed change is saved.
  useEffect(() => {
    if (!plan) return;
    latest.current = plan;
    useFurnitureStore.getState().load(plan.floors[0]!.furniture, (furniture, finishes) => {
      latest.current = withEdits(plan, furniture, finishes);
      saver.current?.schedule({ plan: latest.current, thumbnail });
    });
  }, [plan]);

  // The camera came to rest, the mode or the time changed: save the view.
  const viewSeen = useRef(false);
  useEffect(() => {
    if (!plan || !projectId) return;
    if (!viewSeen.current) {
      viewSeen.current = true;
      return;
    }
    if (mode === "walk") return;
    const view = currentView(useViewerStore.getState().rig);
    if (view) saver.current?.schedule({ view, thumbnail });
  }, [plan, projectId, viewVersion, mode, timeOfDay]);

  // The list gets a 3D image once the textures have had time to load.
  useEffect(() => {
    if (!plan || !projectId || qa) return;
    const t = setTimeout(() => saver.current?.schedule({ thumbnail }), 4000);
    return () => clearTimeout(t);
  }, [plan, projectId, qa]);

  // The first 3D view of a drawing builds the house out of it.
  useEffect(() => {
    if (plan && projectId && !plan.source.model && takeFresh(projectId)) playBuildup();
  }, [plan, projectId]);

  const editing = mode !== "walk" && !qa && !photo && !show;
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

  const save = () => {
    if (saver.current) {
      const view = currentView(useViewerStore.getState().rig);
      saver.current.schedule({
        ...(latest.current ? { plan: latest.current } : {}),
        ...(view ? { view } : {}),
        thumbnail,
      });
      void saver.current.flush();
    } else if (onSave && latest.current) void onSave(latest.current);
  };
  const ready = state.status === "ready";

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="mat flex items-center justify-between gap-x-4 gap-y-2 bg-background px-4 py-2.5 text-foreground max-lg:flex-wrap max-sm:px-2">
        <div className="flex items-baseline gap-4">
          <h1 className="wordmark">
            <button type="button" onClick={onHome}>
              EV3D
            </button>
          </h1>
          {ready && <span className="text-sm font-medium">{t(state.plan.name)}</span>}
          {projectId && <SaveStatus />}
        </div>
        {/* On a phone the buttons go on lines of their own instead of off the screen. */}
        <div className="flex items-center gap-2 max-lg:flex-wrap max-sm:gap-1.5">
          {ready && editing && (
            <Button
              size="sm"
              variant={catalogOpen ? "on" : "ghost"}
              onClick={() => setCatalogOpen(!catalogOpen)}
              aria-pressed={catalogOpen}
              data-testid="toggle-catalog"
            >
              {t("Eşyalar")}
            </Button>
          )}
          {ready && editing && !state.plan.source.model && (
            <DecorMenu floor={state.plan.floors[0]!} />
          )}
          {ready && !photo && !show && <ModeSwitcher />}
          {ready && !qa && mode !== "walk" && !photo && !show && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => useViewerStore.getState().setPhoto(true)}
                data-testid="open-photo"
              >
                {t("Fotoğraf")}
              </Button>
              <Button size="sm" variant="ghost" onClick={save} data-testid="save-project">
                {t("Kaydet")}
              </Button>
              <ExportMenu
                plan={() => latest.current}
                view={() => currentView(useViewerStore.getState().rig)}
              />
            </>
          )}
          {!(ready && state.plan.source.model) && !photo && !show && (
            <Button size="sm" variant="outline" className="board" onClick={onEdit}>
              {t("2D'de düzenle")}
            </Button>
          )}
          {!qa && !photo && !show && mode !== "walk" && <LangSwitch />}
        </div>
      </header>
      <main className="relative min-h-0 flex-1" onDragOver={onDragOver} onDrop={onDrop}>
        {state.status === "loading" && (
          <p className="p-4 text-sm text-muted-foreground">{t("Plan yükleniyor…")}</p>
        )}
        {state.status === "error" && (
          <p className="p-4 text-sm text-destructive" role="alert">
            {t(state.message)}
          </p>
        )}
        {state.status === "ready" && (
          <>
            <Viewer
              plan={state.plan}
              cameraPreset={isCameraPreset(cam) ? cam : undefined}
              initialPose={initialPose}
            />
            {mode === "walk" && !show && <WalkHud />}
            {editing && catalogOpen && <CatalogPanel />}
            {editing && <FurniturePanel />}
            {photo && <PhotoPanel name={state.plan.name} />}
            {mode !== "walk" && !photo && !show && state.warnings.length > 0 && (
              <ul className="absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-note p-2 text-xs text-note-foreground">
                {state.warnings.map((w) => (
                  <li key={w}>{t(w)}</li>
                ))}
              </ul>
            )}
            {!qa && !photo && <ShowBar plan={state.plan} />}
            {mode !== "walk" && !qa && !photo && !show && (
              <SceneControls
                planTimeOfDay={state.plan.settings.timeOfDay}
                hasPaper={!!state.plan.source.backgroundImage}
                hasWalls={!state.plan.source.model}
              />
            )}
            {stats && <FpsReadout />}
            {mode !== "walk" && !qa && !photo && !show && (
              <p className="pointer-events-none absolute bottom-3 left-3 text-xs text-muted-foreground max-md:hidden">
                {mode === "top"
                  ? t("Sürükle: kaydır · Tekerlek: yakınlaştır")
                  : t("Sol tık: döndür · Sağ tık: kaydır · Tekerlek: yakınlaştır")}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
