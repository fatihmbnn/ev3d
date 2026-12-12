import { Vector3 } from "three";
import { captureFrame } from "@/features/export/captureFrame";
import type { SceneRig } from "@/store/viewerStore";
import { useViewerStore } from "@/store/viewerStore";
import type { ViewState } from "./repo";

/** The camera and lighting to restore next time (orbit and top only; walking is not a view). */
export function currentView(rig: SceneRig | null): ViewState | null {
  const { mode, timeOfDay } = useViewerStore.getState();
  const controls = rig?.controls();
  if (!rig || !controls || mode === "walk") return null;
  const camera = rig.three().camera;
  const target = controls.getTarget(new Vector3());
  const round = (v: Vector3) =>
    v.toArray().map((n) => Math.round(n * 1000) / 1000) as ViewState["target"];
  return { mode, position: round(camera.position), target: round(target), timeOfDay };
}

/** Draws `source` into a w×h canvas, cropped to fill (object-fit: cover). */
export function coverCanvas(
  source: CanvasImageSource & { width: number; height: number },
  w: number,
  h: number,
) {
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return out;
  const scale = Math.max(w / source.width, h / source.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, w, h);
  return out;
}

/**
 * Small image of the 3D view for "Projelerim": a copy of the next frame the viewer draws.
 * (Rendering the scene again just for this would recompile every material: seconds on Windows.)
 */
export function captureThumbnail(w = 320, h = 200): Promise<string | null> {
  return captureFrame((canvas) => coverCanvas(canvas, w, h).toDataURL("image/webp", 0.8));
}
