import { create } from "zustand";
import { useViewerStore } from "@/store/viewerStore";

export interface CaptureJob {
  /** Pixel ratio to render at, or null for the current one. */
  dpr: number | null;
  /** Frames to wait for the composer to follow a new size. */
  wait: number;
  restoreDpr: number;
  /** Called with the canvas right after the composer has drawn it (same task). */
  read: (canvas: HTMLCanvasElement) => void;
  cancel: () => void;
}

export const useCapture = create<{ job: CaptureJob | null }>(() => ({ job: null }));

/** Factor of the screenshot resolution over the canvas' CSS size (doc §10: 2×). */
export const SCREENSHOT_SCALE = 2;

/** Gives up when no frame is drawn (hidden tab, page closing). */
const CAPTURE_TIMEOUT_MS = 3000;

/**
 * Reads the next frame the viewer draws, post-processing included. Reading the canvas this way
 * costs nothing: rendering the scene again with other settings would recompile every material.
 * `dpr` renders that frame at another pixel ratio first. Resolves null if no frame comes.
 */
export function captureFrame<T>(read: (canvas: HTMLCanvasElement) => T, dpr: number | null = null) {
  const rig = useViewerStore.getState().rig;
  if (!rig || useCapture.getState().job || useViewerStore.getState().photo) {
    return Promise.resolve(null);
  }
  const state = rig.three();
  const restoreDpr = state.viewport.dpr;
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => job.cancel(), CAPTURE_TIMEOUT_MS);
    const job: CaptureJob = {
      dpr,
      wait: dpr === null ? 0 : 3,
      restoreDpr,
      read: (canvas) => {
        clearTimeout(timer);
        try {
          resolve(read(canvas));
        } catch {
          resolve(null);
        }
      },
      cancel: () => {
        if (useCapture.getState().job !== job) return;
        useCapture.setState({ job: null });
        if (dpr !== null) state.setDpr(restoreDpr);
        resolve(null);
      },
    };
    useCapture.setState({ job });
    if (dpr !== null) state.setDpr(dpr);
    state.invalidate();
  });
}

/**
 * Screenshot at 2× the canvas' CSS size whatever the quality profile: the canvas is re-rendered
 * at that pixel ratio for a few frames, read after the composer has drawn, then restored.
 */
export async function requestScreenshot(scale = SCREENSHOT_SCALE): Promise<Blob | null> {
  // toBlob takes its copy of the canvas when called; the encoding finishes later.
  const pending = await captureFrame(
    (canvas) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")),
    scale,
  );
  return pending ? await pending : null;
}
