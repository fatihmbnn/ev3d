/// <reference lib="webworker" />
import { analyzeGeometry, type Geometry, type RGBAImage } from "@ev3d/importers";
import { segmentWalls } from "./wallModel";

export type WorkerRequest = { image: RGBAImage; useModel: boolean };
export type WorkerMessage =
  | { type: "progress"; step: string; fraction: number }
  | { type: "done"; geometry: Geometry }
  | { type: "error"; message: string };

const post = (m: WorkerMessage, transfer: Transferable[] = []) =>
  (self as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  try {
    const geometry = await analyzeGeometry(e.data.image, {
      segmentWalls: e.data.useModel ? (g) => segmentWalls(g) : undefined,
      onProgress: (step, fraction) => post({ type: "progress", step, fraction }),
    });
    const buf = geometry.image.data.buffer as ArrayBuffer;
    post({ type: "done", geometry }, buf === e.data.image.data.buffer ? [] : [buf]);
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
