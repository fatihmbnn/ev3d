import type { CameraControlsImpl } from "@react-three/drei";
import type { RootState } from "@react-three/fiber";
import { create } from "zustand";
import {
  defaultQuality,
  stepDown,
  type QualityLevel,
} from "../features/viewer/quality/qualityProfiles";
import type { WallView } from "../features/viewer/house/wallView";

/** Camera modes: maket (orbit), kuşbakışı (top) and gezinme (walk). */
export type ViewMode = "orbit" | "top" | "walk";

/** Handles into the mounted canvas, for saving the view, screenshots, export and photo mode. */
export interface SceneRig {
  three: () => RootState;
  controls: () => CameraControlsImpl | null;
}

/** Guided shows that own the camera: the house building itself, or a tour of the rooms. */
export type Show = "buildup" | "tour";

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
  rig: SceneRig | null;
  /** Bumped when the user stops moving the camera (the view is worth saving). */
  viewVersion: number;
  /** Shows the imported drawing under the model. */
  paper: boolean;
  setPaper: (paper: boolean) => void;
  /** Walls of the maket: whole, cut down in front of the camera, or all cut down. */
  wallView: WallView;
  /** A GLB export is reading the scene: the house is whole meanwhile. */
  exporting: boolean;
  /** Photo mode: the path tracer owns the canvas. */
  photo: boolean;
  /** The show that is playing; editing and the free camera are off meanwhile. */
  show: Show | null;
  setShow: (show: Show | null) => void;
  /** Pixel ratio while a video is recorded; null = the one of the quality profile. */
  videoDpr: number | null;
  /** The post-processing composer is mounted and draws each frame. */
  effects: boolean;
  setEffects: (effects: boolean) => void;
  setRig: (rig: SceneRig | null) => void;
  bumpView: () => void;
  setPhoto: (photo: boolean) => void;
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
  rig: null,
  viewVersion: 0,
  photo: false,
  paper: true,
  setPaper: (paper) => set({ paper }),
  wallView: "front",
  exporting: false,
  show: null,
  setShow: (show) => set({ show }),
  videoDpr: null,
  effects: false,
  setEffects: (effects) => set({ effects }),
  setRig: (rig) => set({ rig }),
  bumpView: () => set((s) => ({ viewVersion: s.viewVersion + 1 })),
  setPhoto: (photo) => set({ photo }),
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
