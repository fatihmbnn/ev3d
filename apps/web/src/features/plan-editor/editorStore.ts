import type { Plan, Vec2 } from "@ev3d/plan-core";
import { create } from "zustand";
import { emptyPlan, type EditResult, type WallKind } from "./model/commands";
import {
  canRedo,
  canUndo,
  initHistory,
  push,
  redo,
  replace,
  undo,
  type History,
} from "./model/history";

export type Tool =
  "select" | "wall" | "split" | "delete" | "door" | "window" | "room" | "calibrate";

export type Selection = { kind: "wall" | "opening" | "room" | "furniture"; id: string } | null;

export interface View {
  /** Pixels per metre. */
  scale: number;
  /** Screen position of the plan origin (px). */
  x: number;
  y: number;
}

interface EditorState {
  history: History<Plan>;
  warnings: string[];
  tool: Tool;
  wallKind: WallKind;
  selection: Selection;
  view: View;
  imageOpacity: number;
  /** Draws the furniture; hidden furniture cannot be picked either. */
  showFurniture: boolean;
  /** Plan at the start of a drag; the whole drag becomes one undo step. */
  dragBase: Plan | null;
  /** Two measured points of the calibration tool. */
  calibration: Vec2[];

  load: (plan: Plan) => void;
  apply: (result: EditResult | null) => boolean;
  beginDrag: () => void;
  dragTo: (result: EditResult) => void;
  endDrag: () => void;
  undo: () => void;
  redo: () => void;
  setTool: (tool: Tool) => void;
  setWallKind: (kind: WallKind) => void;
  select: (selection: Selection) => void;
  setView: (view: View) => void;
  setImageOpacity: (opacity: number) => void;
  setCalibration: (points: Vec2[]) => void;
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  history: initHistory(emptyPlan()),
  warnings: [],
  tool: "wall",
  wallKind: "exterior",
  selection: null,
  view: { scale: 50, x: 80, y: 80 },
  imageOpacity: 0.5,
  showFurniture: true,
  dragBase: null,
  calibration: [],

  load: (plan) =>
    set({
      history: initHistory(plan),
      warnings: [],
      selection: null,
      dragBase: null,
      calibration: [],
      tool: plan.floors[0]!.walls.length ? "select" : "wall",
      wallKind: plan.floors[0]!.walls.length ? "interior" : "exterior",
    }),
  apply: (result) => {
    if (!result) return false;
    if (result.plan === get().history.present) {
      if (result.warnings.length) set({ warnings: result.warnings });
      return false;
    }
    set((s) => ({ history: push(s.history, result.plan), warnings: result.warnings }));
    return true;
  },
  beginDrag: () => set((s) => ({ dragBase: s.history.present })),
  dragTo: (result) =>
    set((s) => ({ history: replace(s.history, result.plan), warnings: result.warnings })),
  endDrag: () =>
    set((s) => {
      if (!s.dragBase) return s;
      const moved = s.history.present !== s.dragBase;
      return {
        dragBase: null,
        history: moved ? push({ ...s.history, present: s.dragBase }, s.history.present) : s.history,
      };
    }),
  undo: () => set((s) => (canUndo(s.history) ? { history: undo(s.history), selection: null } : s)),
  redo: () => set((s) => (canRedo(s.history) ? { history: redo(s.history), selection: null } : s)),
  setTool: (tool) =>
    set({ tool, calibration: [], selection: tool === "select" ? get().selection : null }),
  setWallKind: (wallKind) => set({ wallKind }),
  select: (selection) => set({ selection }),
  setView: (view) => set({ view }),
  setImageOpacity: (imageOpacity) => set({ imageOpacity }),
  setCalibration: (calibration) => set({ calibration }),
}));

export const usePlanDoc = () => useEditorStore((s) => s.history.present);

// Test hook (dev server only).
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__ev3dEditor = useEditorStore;
}
