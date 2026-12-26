import { Plan, normalizePlan } from "@ev3d/plan-core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SaveStatus } from "@/features/projects/SaveStatus";
import {
  createAutosaver,
  openProject,
  startProject,
  type Autosaver,
} from "@/features/projects/store";
import { planThumbnail } from "@/features/projects/thumbnail";
import { useEditorStore } from "./editorStore";
import { deleteOpening, deleteWall, emptyPlan, floorOf } from "./model/commands";
import { deleteFurniture } from "./model/furniture";
import { checkForExport } from "./model/exportCheck";
import { fitView } from "./model/view";
import { PlanCanvas } from "./PlanCanvas";
import { PropertiesPanel } from "./PropertiesPanel";
import { Toolbar } from "./Toolbar";
import { isTyping, TOOLS } from "./tools";
import { LangSwitch } from "@/i18n/LangSwitch";
import { t } from "@/i18n";

interface Props {
  source: "draft" | "new" | "sample";
  /** Project to open for "draft" (else the current one). */
  project?: string;
  sampleUrl: string;
  /** A new project was created for "new" or "sample" (the URL should point at it). */
  onProject: (id: string) => void;
  /** Opens 3D with the saved project. */
  onOpen3D: (id: string) => void;
  onHome: () => void;
}

/** 2D plan editor ("2D Düzeltme"): toolbar, Konva canvas, properties and "3D'ye Geç". */
export function EditorScreen({ source, project, sampleUrl, onProject, onOpen3D, onHome }: Props) {
  const plan = useEditorStore((s) => s.history.present);
  const [ready, setReady] = useState(false);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const size = useElementSize(box);

  const saver = useRef<Autosaver | null>(null);
  const onProjectRef = useRef(onProject);
  // Kept current after each render, so the loading effect below can run only once.
  useEffect(() => {
    onProjectRef.current = onProject;
  });

  /** The project in the editor store. */
  const opened = useRef<string | null>(null);

  // Load the starting plan once: the project, or a new project for "new" / "sample".
  useEffect(() => {
    let cancelled = false;
    const begin = (id: string, p: Plan) => {
      if (cancelled) return;
      opened.current = id;
      useEditorStore.getState().load(p);
      saver.current = createAutosaver(id);
      setReady(true);
    };
    const fresh = async (p: Plan) => {
      const id = await startProject(p);
      if (cancelled) return;
      onProjectRef.current(id);
      begin(id, p);
    };
    void (async () => {
      if (source === "draft") {
        // A new plan just got its own address: reading it again would drop what was drawn since.
        if (project && project === opened.current) {
          saver.current = createAutosaver(project);
          return;
        }
        const found = await openProject(project);
        if (found) return begin(found.meta.id, found.plan);
        return fresh(emptyPlan());
      }
      if (source === "new") return fresh(emptyPlan());
      const sample = await fetch(sampleUrl)
        .then((r) => r.json())
        .then((json: unknown) => normalizePlan(Plan.parse(json)).plan)
        .catch(() => emptyPlan());
      return fresh(sample);
    })();
    return () => {
      cancelled = true;
      void saver.current?.dispose();
      saver.current = null;
    };
  }, [source, project, sampleUrl]);

  // Fit the view when a plan is loaded and the canvas has a size.
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || fitted.current || !size.width) return;
    fitted.current = true;
    const walls = floorOf(useEditorStore.getState().history.present).walls;
    useEditorStore.getState().setView(fitView(walls, size.width, size.height));
  }, [ready, size.width, size.height]);

  // Autosave (2 s debounce, doc §10). The list shows the plan drawing until 3D makes an image.
  const loaded = useRef<Plan | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (loaded.current === null) {
      loaded.current = plan;
      return;
    }
    if (plan === loaded.current) return;
    saver.current?.schedule({ plan, thumbnail: async () => planThumbnail(plan) });
  }, [plan, ready]);

  // Shortcuts (doc §5): W wall, D door, P window, Del delete, Ctrl+Z / Ctrl+Shift+Z.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || confirm) return;
      const s = useEditorStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === "Delete" || (e.key === "Backspace" && s.tool !== "wall")) {
        const sel = s.selection;
        const p = s.history.present;
        if (sel?.kind === "wall") s.apply(deleteWall(p, sel.id));
        else if (sel?.kind === "opening") s.apply(deleteOpening(p, sel.id));
        else if (sel?.kind === "furniture") s.apply(deleteFurniture(p, sel.id));
        if (sel?.kind !== "room") s.select(null);
        return;
      }
      // Digits are wall lengths while drawing; letters pick tools.
      const tool = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (tool) s.setTool(tool.tool);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm]);

  const go3D = () => {
    const check = checkForExport(plan);
    if (check.blocked) {
      setBlocked(check.blocked);
      return;
    }
    if (check.warnings.length) setConfirm(check.warnings);
    else open3D();
  };
  const open3D = () => {
    const s = saver.current;
    if (!s) return;
    s.schedule({ plan, thumbnail: async () => planThumbnail(plan) });
    setConfirm(null);
    void s.flush().then(() => onOpen3D(s.id));
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="mat flex items-center justify-between gap-4 bg-background px-4 py-2.5 text-foreground">
        <div className="flex items-baseline gap-3">
          <button type="button" onClick={onHome} className="wordmark">
            EV3D
          </button>
          <span className="text-sm font-medium">
            {t("2D düzeltme")} · {t(plan.name)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {ready && <SaveStatus />}
          {blocked && (
            <span
              role="alert"
              className="rounded-md bg-note px-2 py-1 text-xs text-note-foreground"
            >
              {t(blocked)}
            </span>
          )}
          <Button size="sm" onClick={go3D} disabled={!ready}>
            {t("3D'ye Geç")}
          </Button>
          <LangSwitch />
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <Toolbar />
        <div
          ref={box}
          data-testid="plan-canvas"
          className="relative min-w-0 flex-1 overflow-hidden"
        >
          {ready && size.width > 0 && <PlanCanvas width={size.width} height={size.height} />}
          <p className="pointer-events-none absolute bottom-3 left-3 text-xs text-muted-foreground">
            {t("Tekerlek: yakınlaştır · Boşluk + sürükle / orta tık: kaydır · Ctrl+Z: geri al")}
          </p>
        </div>
        <PropertiesPanel />
      </div>
      {confirm && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-mat/70">
          <div role="alertdialog" aria-labelledby="confirm-title" className="board-panel w-96 p-5">
            <h2
              id="confirm-title"
              className="mb-3 font-display text-2xl leading-none font-extrabold"
            >
              {t("Planda sorunlar var")}
            </h2>
            <ul className="mb-3 list-disc pl-5 text-sm">
              {confirm.map((w) => (
                <li key={w}>{t(w)}</li>
              ))}
            </ul>
            <p className="mb-4 text-sm text-muted-foreground">{t("Yine de 3D'ye geçilsin mi?")}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirm(null)}>
                {t("Düzenlemeye dön")}
              </Button>
              <Button size="sm" onClick={open3D}>
                {t("Yine de devam")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}
