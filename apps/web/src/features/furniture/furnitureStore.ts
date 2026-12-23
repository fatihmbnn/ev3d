import {
  addFurniture,
  duplicateFurniture,
  removeFurniture,
  updateFurniture,
  type FurnitureInstance,
  type FurniturePatch,
} from "@ev3d/plan-core";
import { create } from "zustand";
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

interface FurnitureState {
  history: History<FurnitureInstance[]>;
  selectedId: string | null;
  preview: Preview | null;
  catalogOpen: boolean;
  /** Called after every committed change (persistence). */
  onCommit: ((items: FurnitureInstance[]) => void) | null;
  load: (items: FurnitureInstance[], onCommit?: (items: FurnitureInstance[]) => void) => void;
  select: (id: string | null) => void;
  setPreview: (p: Preview | null) => void;
  setCatalogOpen: (open: boolean) => void;
  add: (item: FurnitureInstance) => void;
  /** Several items as one undo step. */
  addAll: (items: readonly FurnitureInstance[]) => void;
  update: (id: string, patch: FurniturePatch) => void;
  remove: (id: string) => void;
  duplicate: (id: string, width: number) => string | null;
  undo: () => void;
  redo: () => void;
}

let counter = 0;
export const newFurnitureId = () => `f-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export const useFurnitureStore = create<FurnitureState>()((set, get) => {
  const commit = (next: FurnitureInstance[], selectedId = get().selectedId) => {
    const history = push(get().history, next);
    if (history === get().history) return;
    set({ history, selectedId, preview: null });
    get().onCommit?.(history.present);
  };
  return {
    history: initHistory<FurnitureInstance[]>([]),
    selectedId: null,
    preview: null,
    catalogOpen: false,
    onCommit: null,
    load: (items, onCommit) =>
      set({
        history: initHistory(items),
        selectedId: null,
        preview: null,
        onCommit: onCommit ?? null,
      }),
    select: (selectedId) => set({ selectedId }),
    setPreview: (preview) => set({ preview }),
    setCatalogOpen: (catalogOpen) => set({ catalogOpen }),
    add: (item) => commit(addFurniture(get().history.present, item), item.id),
    addAll: (items) => commit([...get().history.present, ...items], null),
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
      set({
        history,
        preview: null,
        selectedId: sel && history.present.some((f) => f.id === sel) ? sel : null,
      });
      get().onCommit?.(history.present);
    },
    redo: () => {
      const h = get().history;
      if (!canRedo(h)) return;
      const history = redo(h);
      set({ history, preview: null });
      get().onCommit?.(history.present);
    },
  };
});

export const selectFurniture = (s: FurnitureState) => s.history.present;

// Test and QA hook (dev server only).
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__ev3dFurniture = useFurnitureStore;
}
