import { create } from "zustand";

/** Camera modes: maket (orbit), kuşbakışı (top) and gezinme (walk). */
export type ViewMode = "orbit" | "top" | "walk";

export interface WalkSpawn {
  x: number;
  z: number;
  /** Heading in radians (three.js yaw, 0 = looking down −Z). */
  yaw: number;
}

interface ViewerState {
  mode: ViewMode;
  /** True once the camera transition into walk mode has finished. */
  walkReady: boolean;
  spawn: WalkSpawn | null;
  canvas: HTMLCanvasElement | null;
  setMode: (mode: ViewMode) => void;
  setWalkReady: (ready: boolean) => void;
  setSpawn: (spawn: WalkSpawn) => void;
  setCanvas: (canvas: HTMLCanvasElement | null) => void;
}

export const useViewerStore = create<ViewerState>()((set) => ({
  mode: "orbit",
  walkReady: false,
  spawn: null,
  canvas: null,
  setMode: (mode) => set((s) => (s.mode === mode ? s : { mode, walkReady: false })),
  setWalkReady: (walkReady) => set({ walkReady }),
  setSpawn: (spawn) => set({ spawn }),
  setCanvas: (canvas) => set({ canvas }),
}));

export const isTouchDevice = () =>
  typeof window !== "undefined" &&
  (navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)").matches);
