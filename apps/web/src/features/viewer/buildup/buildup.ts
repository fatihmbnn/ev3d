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

export function stopShow() {
  useViewerStore.getState().setShow(null);
}

/** Projects imported in this session whose first 3D view should build itself. */
const fresh = new Set<string>();
export const markFresh = (projectId: string) => void fresh.add(projectId);
/** True once per fresh project, unless the system asks for reduced motion. */
export function takeFresh(projectId: string): boolean {
  return fresh.delete(projectId) && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
