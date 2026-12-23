import { useViewerStore } from "@/store/viewerStore";
import type { Timeline } from "./timeline";

/**
 * Clock of the build-up, read every frame by the house and the furniture. Outside React on
 * purpose (60 Hz updates).
 */
const live = { timeline: null as Timeline | null, t: 0 };

/** Furniture models that are still loading; the build-up waits for them. */
export const buildupLoading = { models: 0 };

/** The running build-up, or null when the house stands. */
export function buildupNow(): { timeline: Timeline; t: number } | null {
  return live.timeline ? { timeline: live.timeline, t: live.t } : null;
}

export function setBuildup(timeline: Timeline | null, t = 0) {
  live.timeline = timeline;
  live.t = t;
}

export function playBuildup() {
  const s = useViewerStore.getState();
  if (s.photo || s.show) return;
  s.setMode("orbit");
  s.setShow("buildup");
}

/** Follows a running show, e.g. to record it. */
export interface ShowWatcher {
  /** The first picture of the show is on the screen. */
  started: () => void;
  /** Share of the show that has been played, 0 … 1. */
  progress: (share: number) => void;
  /** Over; `finished` is false when it was skipped. */
  ended: (finished: boolean) => void;
}
let watcher: { w: ShowWatcher; frames: number } | null = null;
export const watchShow = (w: ShowWatcher | null) => {
  watcher = w && { w, frames: 0 };
};
/** Frames until a new canvas size has reached the screen. */
const SETTLE_FRAMES = 3;
/** Directors call this every frame that belongs to the show. */
export function showTime(share: number) {
  if (!watcher) return;
  watcher.frames++;
  if (watcher.frames === SETTLE_FRAMES) watcher.w.started();
  else if (watcher.frames > SETTLE_FRAMES) watcher.w.progress(share);
}
/** Seconds the last picture stays in a video; the walls in front go down meanwhile. */
export const showHold = () => (watcher ? 1.8 : 0);

function endShow(finished: boolean) {
  const s = useViewerStore.getState();
  if (!s.show) return;
  watcher?.w.ended(finished);
  if (s.show === "tour") s.setMode("orbit");
  s.setShow(null);
}
export const stopShow = () => endShow(false);
export const finishShow = () => endShow(true);

/** Projects imported in this session whose first 3D view should build itself. */
const fresh = new Set<string>();
export const markFresh = (projectId: string) => void fresh.add(projectId);
/** True once per fresh project, unless the system asks for reduced motion. */
export function takeFresh(projectId: string): boolean {
  return fresh.delete(projectId) && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
