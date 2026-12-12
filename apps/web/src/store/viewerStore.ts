import { create } from "zustand";
import {
  defaultQuality,
  stepDown,
  type QualityLevel,
} from "../features/viewer/quality/qualityProfiles";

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
  /** Active render profile. */
  quality: QualityLevel;
  /** When true, PerformanceMonitor may lower the profile. A manual choice turns it off. */
  autoQuality: boolean;
  /** Local hour 0–24; null = the plan's `settings.timeOfDay`. */
  timeOfDay: number | null;
  /** Visual QA mode: fixed lighting and quality, no auto quality, no UI overlays. */
  qa: boolean;
  /** Continuous rendering with an FPS readout. */
  stats: boolean;
  setFlags: (flags: { qa?: boolean; stats?: boolean }) => void;
  setQuality: (quality: QualityLevel, auto?: boolean) => void;
  declineQuality: () => void;
  setTimeOfDay: (hour: number | null) => void;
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
  quality: defaultQuality(isTouchDevice()),
  autoQuality: true,
  timeOfDay: null,
  qa: false,
  stats: false,
  setFlags: (flags) => set(flags),
  setQuality: (quality, auto = false) => set({ quality, autoQuality: auto }),
  declineQuality: () => set((s) => (s.autoQuality ? { quality: stepDown(s.quality) } : s)),
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  setMode: (mode) => set((s) => (s.mode === mode ? s : { mode, walkReady: false })),
  setWalkReady: (walkReady) => set({ walkReady }),
  setSpawn: (spawn) => set({ spawn }),
  setCanvas: (canvas) => set({ canvas }),
}));

export function isTouchDevice(): boolean {
  return (
    typeof window !== "undefined" &&
    (navigator.maxTouchPoints > 0 || !!window.matchMedia?.("(pointer: coarse)").matches)
  );
}
