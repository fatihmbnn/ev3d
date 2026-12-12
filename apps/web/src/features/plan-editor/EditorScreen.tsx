import { Plan, normalizePlan } from "@ev3d/plan-core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "./editorStore";
import { deleteOpening, deleteWall, emptyPlan, floorOf } from "./model/commands";
import { loadDraft, saveDraft } from "./model/draft";
import { checkForExport } from "./model/exportCheck";
import { fitView } from "./model/view";
import { PlanCanvas } from "./PlanCanvas";
import { PropertiesPanel } from "./PropertiesPanel";
import { Toolbar } from "./Toolbar";
import { isTyping, TOOLS } from "./tools";

interface Props {
  source: "draft" | "new" | "sample";
  sampleUrl: string;
  /** Opens 3D with the (saved) draft. */
  onOpen3D: () => void;
  onHome: () => void;
}

/** 2D plan editor ("2D Düzeltme"): toolbar, Konva canvas, properties and "3D'ye Geç". */
export function EditorScreen({ source, sampleUrl, onOpen3D, onHome }: Props) {
  const plan = useEditorStore((s) => s.history.present);
  const [ready, setReady] = useState(false);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const size = useElementSize(box);

  // Load the starting plan once.
  useEffect(() => {
    let cancelled = false;
    const start = (p: Plan) => {
      if (cancelled) return;
      useEditorStore.getState().load(p);
      setReady(true);
    };
    if (source === "new") start(emptyPlan());
    else if (source === "draft") start(loadDraft() ?? emptyPlan());
    else
      fetch(sampleUrl)
        .then((r) => r.json())
        .then((json: unknown) => start(normalizePlan(Plan.parse(json)).plan))
        .catch(() => start(emptyPlan()));
    return () => {
      cancelled = true;
    };
  }, [source, sampleUrl]);

  // Fit the view when a plan is loaded and the canvas has a size.
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || fitted.current || !size.width) return;
    fitted.current = true;
    const walls = floorOf(useEditorStore.getState().history.present).walls;
    useEditorStore.getState().setView(fitView(walls, size.width, size.height));
  }, [ready, size.width, size.height]);

  // Autosave (debounced).
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => saveDraft(plan), 300);
    return () => clearTimeout(t);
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
    saveDraft(plan);
    setConfirm(null);
    onOpen3D();
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-2">
        <div className="flex items-baseline gap-3">
          <button type="button" onClick={onHome} className="text-lg font-semibold">
            EV3D
          </button>
          <span className="text-sm text-muted-foreground">2D düzeltme · {plan.name}</span>
        </div>
        <div className="flex items-center gap-2">
          {blocked && (
            <span role="alert" className="text-xs text-destructive">
              {blocked}
            </span>
          )}
          <Button size="sm" onClick={go3D} disabled={!ready}>
            3D'ye Geç
          </Button>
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
          <p className="pointer-events-none absolute bottom-2 left-2 text-xs text-muted-foreground">
            Tekerlek: yakınlaştır · Boşluk + sürükle / orta tık: kaydır · Ctrl+Z: geri al
          </p>
        </div>
        <PropertiesPanel />
      </div>
      {confirm && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/30">
          <div
            role="alertdialog"
            aria-labelledby="confirm-title"
            className="w-96 rounded-lg bg-background p-4 shadow-lg"
          >
            <h2 id="confirm-title" className="mb-2 font-semibold">
              Planda sorunlar var
            </h2>
            <ul className="mb-3 list-disc pl-5 text-sm">
              {confirm.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            <p className="mb-4 text-sm text-muted-foreground">Yine de 3D'ye geçilsin mi?</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirm(null)}>
                Düzenlemeye dön
              </Button>
              <Button size="sm" onClick={open3D}>
                Yine de devam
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
