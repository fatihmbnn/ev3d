import {
  finishPlan,
  parseDimension,
  unnamedRoomCrops,
  type AnalysisReport,
  type ChannelStatus,
  type Geometry,
  type OcrText,
  type RGBAImage,
} from "@ev3d/importers";
import type { Plan, SpecLookup } from "@ev3d/plan-core";
import { loadCatalog } from "@/features/furniture/catalog";
import type { WorkerMessage, WorkerRequest } from "./analysis.worker";
import { decodeImageFile, toDataUrl } from "./decode";
import { recognizeText } from "./ocr";
import { nameRoomsWithVlm, recognizeWithVlm, vlmStatus } from "./vlm";

const UNDERLAY_MAX = 2400;

export interface ImportResult {
  plan: Plan;
  warnings: string[];
  report: AnalysisReport;
  seconds: number;
  /** Texts the plan was built from (image imports; for the accuracy reports). */
  texts?: OcrText[];
}

export type OnProgress = (step: string, fraction: number) => void;

/** Sizes of the catalog models; without the catalog the plan is imported unfurnished. */
async function catalogSpecs(): Promise<SpecLookup | undefined> {
  try {
    const byId = new Map((await loadCatalog()).items.map((i) => [i.id, i]));
    return (id) => byId.get(id);
  } catch {
    return undefined;
  }
}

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
  opts: { useModel?: boolean; useVlm?: boolean } = {},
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
  opts: { useModel?: boolean; useVlm?: boolean; format?: "image" | "pdf" } = {},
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
  // The local vision model reads the small CAD text (names, areas, finishes, size tags).
  let vlm: ChannelStatus = "off";
  let failedTiles = 0;
  let vlmModel: string | null = null;
  if (opts.useVlm ?? true) {
    const status = await vlmStatus();
    if (!status.available || !status.model) vlm = "unavailable";
    else {
      onProgress("Yazılar yapay zekâ ile okunuyor", 0.8);
      try {
        // The model reads the original pixels, enlarged smoothly; boxes are then mapped to the
        // analysis frame (enlarged blockily for small screenshots).
        const up = geometry.upscale;
        const answer = await recognizeWithVlm(
          up > 1 ? image : geometry.image,
          status.model,
          (f) => onProgress("Yazılar yapay zekâ ile okunuyor", 0.8 + f * 0.14),
          { textScale: up > 1 ? 2 * up : undefined },
        );
        failedTiles = answer.failedTiles;
        const read = answer.texts.map((t) => ({
          ...t,
          x0: t.x0 * up,
          x1: t.x1 * up,
          y0: t.y0 * up,
          y1: t.y1 * up,
        }));
        // The model reads names, areas and tags far better than Tesseract, whose misreads
        // would name the wrong rooms: from Tesseract only dimension figures are kept.
        texts = [...read, ...(texts ?? []).filter((t) => parseDimension(t.text) !== null)];
        vlm = "ok";
        vlmModel = status.model;
      } catch {
        vlm = "failed";
      }
    }
  }
  onProgress("Plan oluşturuluyor", 0.95);
  // The underlay is stored with the draft: at most 2400 px keeps it within localStorage.
  const k = Math.min(1, UNDERLAY_MAX / Math.max(geometry.image.width, geometry.image.height));
  const backgroundImage = await toDataUrl(geometry.image, 0.85, k);
  const name = fileName.replace(/\.[^.]+$/, "");
  const specs = await catalogSpecs();
  let r = finishPlan(geometry, { texts, ocr, vlm, fileName, backgroundImage, name, specs });
  // Rooms still unnamed: the model reads each one on its own crop (small labels like "W.c.").
  if (vlm === "ok" && vlmModel) {
    const crops = unnamedRoomCrops(
      r.plan.floors[0]!.rooms,
      r.report.scale.pixelsPerMeter,
      geometry.deskew,
      geometry.image.width,
      geometry.image.height,
    );
    if (crops.length) {
      onProgress("Odalar adlandırılıyor", 0.95);
      const up = geometry.upscale;
      const named = await nameRoomsWithVlm(
        up > 1 ? image : geometry.image,
        up > 1 ? up : 1,
        vlmModel,
        crops,
      );
      if (named.length) {
        texts = [...(texts ?? []), ...named];
        r = finishPlan(geometry, { texts, ocr, vlm, fileName, backgroundImage, name, specs });
      }
    }
  }
  if (opts.format === "pdf") r.plan.source.format = "pdf";
  if (r.plan.source.pixelsPerMeter) r.plan.source.pixelsPerMeter *= k;
  if (ocr === "failed") r.warnings.unshift("Yazı tanıma (OCR) çalışmadı; oda isimlerini elle gir.");
  onProgress("Bitti", 1);
  if (failedTiles > 0)
    r.warnings.push(
      `Plandaki yazıların bir bölümü okunamadı (${failedTiles} parça). Oda adlarını kontrol edin ya da tekrar içe aktarın.`,
    );
  return { ...r, seconds: (performance.now() - t0) / 1000, texts: texts ?? [] };
}
