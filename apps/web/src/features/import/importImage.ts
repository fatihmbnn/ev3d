import {
  finishPlan,
  type AnalysisReport,
  type ChannelStatus,
  type Geometry,
  type OcrText,
  type RGBAImage,
} from "@ev3d/importers";
import type { Plan } from "@ev3d/plan-core";
import type { WorkerMessage, WorkerRequest } from "./analysis.worker";
import { decodeImageFile, toDataUrl } from "./decode";
import { recognizeText } from "./ocr";

const UNDERLAY_MAX = 2400;

export interface ImportResult {
  plan: Plan;
  warnings: string[];
  report: AnalysisReport;
  seconds: number;
}

export type OnProgress = (step: string, fraction: number) => void;

function runWorker(image: RGBAImage, useModel: boolean, onProgress: OnProgress): Promise<Geometry> {
  const worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Geometry>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      if (m.type === "progress") onProgress(m.step, m.fraction * 0.75);
      else if (m.type === "done") resolve(m.geometry);
      else reject(new Error(m.message));
    };
    worker.onerror = (e) => reject(new Error(e.message || "Analiz başarısız"));
    const req: WorkerRequest = { image, useModel };
    worker.postMessage(req);
  }).finally(() => worker.terminate());
}

/**
 * Image file → PlanJSON, entirely in the browser: classic CV + ONNX wall mask in a worker,
 * then local Tesseract OCR for room names and dimensions. Every channel may fail on its own;
 * the plan is still produced from what is left.
 */
export async function importImageFile(
  file: File,
  onProgress: OnProgress,
  opts: { useModel?: boolean } = {},
): Promise<ImportResult> {
  const t0 = performance.now();
  onProgress("Dosya okunuyor", 0);
  const image = await decodeImageFile(file);
  const r = await importImage(image, file.name, onProgress, opts);
  return { ...r, seconds: (performance.now() - t0) / 1000 };
}

/** Plan image pixels (a photo, a scan, a rendered PDF page) → PlanJSON. */
export async function importImage(
  image: RGBAImage,
  fileName: string,
  onProgress: OnProgress,
  opts: { useModel?: boolean; format?: "image" | "pdf" } = {},
): Promise<ImportResult> {
  const t0 = performance.now();
  let geometry: Geometry;
  try {
    geometry = await runWorker(image, opts.useModel ?? true, onProgress);
  } catch {
    // The model (or the worker) crashed: classic channel only.
    geometry = await runWorker(image, false, onProgress);
    geometry.ml = "failed";
  }
  onProgress("Yazılar okunuyor (OCR)", 0.78);
  let texts: OcrText[] | null = null;
  let ocr: ChannelStatus = "ok";
  try {
    texts = await recognizeText(geometry.image);
  } catch {
    ocr = "failed";
  }
  onProgress("Plan oluşturuluyor", 0.95);
  // The underlay is stored with the draft: at most 2400 px keeps it within localStorage.
  const k = Math.min(1, UNDERLAY_MAX / Math.max(geometry.image.width, geometry.image.height));
  const backgroundImage = await toDataUrl(geometry.image, 0.85, k);
  const name = fileName.replace(/\.[^.]+$/, "");
  const r = finishPlan(geometry, { texts, ocr, fileName, backgroundImage, name });
  if (opts.format === "pdf") r.plan.source.format = "pdf";
  if (r.plan.source.pixelsPerMeter) r.plan.source.pixelsPerMeter *= k;
  if (ocr === "failed") r.warnings.unshift("Yazı tanıma (OCR) çalışmadı; oda isimlerini elle gir.");
  onProgress("Bitti", 1);
  return { ...r, seconds: (performance.now() - t0) / 1000 };
}
