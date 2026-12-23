import {
  addFurniture,
  duplicateFurniture,
  removeFurniture,
  updateFurniture,
  type FurnitureInstance,
  type FurniturePatch,
} from "@ev3d/plan-core";
import { create } from "zustand";
import type { Finishes } from "../decor/decor";
import {
  canRedo,
  canUndo,
  initHistory,
  push,
  redo,
  undo,
  type History,
} from "../plan-editor/model/history";

/** Live pose while dragging or rotating; committed (or reverted) on release. */
export interface Preview {
  id: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  colliding: boolean;
}

type OnCommit = (items: FurnitureInstance[], finishes: Finishes | null) => void;

/** The finishes that belong to each state of the furniture in the undo history. */
const finishesOf = new WeakMap<FurnitureInstance[], Finishes>();

interface FurnitureState {
  history: History<FurnitureInstance[]>;
  selectedId: string | null;
  preview: Preview | null;
  catalogOpen: boolean;
  /** Room finishes of a decor style; null = those of the plan. Undone with the furniture. */
  finishes: Finishes | null;
  /** Called after every committed change (persistence). */
  onCommit: OnCommit | null;
  load: (items: FurnitureInstance[], onCommit?: OnCommit) => void;
  select: (id: string | null) => void;
  setPreview: (p: Preview | null) => void;
  setCatalogOpen: (open: boolean) => void;
  add: (item: FurnitureInstance) => void;
  /** Several items as one undo step. */
  addAll: (items: readonly FurnitureInstance[]) => void;
  /** Furniture and room finishes of a decor style as one undo step. */
  restyle: (items: readonly FurnitureInstance[], finishes: Finishes) => void;
  update: (id: string, patch: FurniturePatch) => void;
  remove: (id: string) => void;
  duplicate: (id: string, width: number) => string | null;
  undo: () => void;
  redo: () => void;
}

let counter = 0;
export const newFurnitureId = () => `f-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export const useFurnitureStore = create<FurnitureState>()((set, get) => {
  const commit = (
    next: FurnitureInstance[],
    selectedId = get().selectedId,
    finishes = get().finishes,
  ) => {
    const history = push(get().history, next);
    if (history === get().history) return;
    if (finishes) finishesOf.set(next, finishes);
    set({ history, selectedId, preview: null, finishes });
    get().onCommit?.(history.present, finishes);
  };
  return {
    history: initHistory<FurnitureInstance[]>([]),
    selectedId: null,
    preview: null,
    catalogOpen: false,
    finishes: null,
    onCommit: null,
    load: (items, onCommit) =>
      set({
        history: initHistory(items),
        selectedId: null,
        preview: null,
        finishes: null,
        onCommit: onCommit ?? null,
      }),
    select: (selectedId) => set({ selectedId }),
    setPreview: (preview) => set({ preview }),
    setCatalogOpen: (catalogOpen) => set({ catalogOpen }),
    add: (item) => commit(addFurniture(get().history.present, item), item.id),
    addAll: (items) => commit([...get().history.present, ...items], null),
    restyle: (items, finishes) => commit([...items], null, finishes),
    update: (id, patch) => {
      const list = get().history.present;
      const next = updateFurniture(list, id, patch);
      if (next.every((f, i) => f === list[i])) return set({ preview: null });
      commit(next);
    },
    remove: (id) => {
      const list = get().history.present;
      const next = removeFurniture(list, [id]);
      if (next.length !== list.length) commit(next, null);
    },
    duplicate: (id, width) => {
      const newId = newFurnitureId();
      const next = duplicateFurniture(get().history.present, id, newId, undefined, width);
      if (next.length === get().history.present.length) return null;
      commit(next, newId);
      return newId;
    },
    undo: () => {
      const h = get().history;
      if (!canUndo(h)) return;
      const history = undo(h);
      const sel = get().selectedId;
      const finishes = finishesOf.get(history.present) ?? null;
      set({
        history,
        finishes,
        preview: null,
        selectedId: sel && history.present.some((f) => f.id === sel) ? sel : null,
      });
      get().onCommit?.(history.present, finishes);
    },
    redo: () => {
      const h = get().history;
      if (!canRedo(h)) return;
      const history = redo(h);
      const finishes = finishesOf.get(history.present) ?? null;
      set({ history, finishes, preview: null });
      get().onCommit?.(history.present, finishes);
    },
  };
});

export const selectFurniture = (s: FurnitureState) => s.history.present;

// Test and QA hook (dev server only).
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__ev3dFurniture = useFurnitureStore;
}
