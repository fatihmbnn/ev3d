import { mergeTexts, textLayer, type OcrText, type RGBAImage } from "@ev3d/importers";

type Worker = import("tesseract.js").Worker;
let worker: Promise<Worker> | null = null;

/** Tesseract with Turkish + English data, all served locally (public/tessdata, /tesseract*). */
async function getWorker(): Promise<Worker> {
  worker ??= (async () => {
    const { createWorker, PSM } = await import("tesseract.js");
    const w = await createWorker(["tur", "eng"], 1, {
      workerPath: "/tesseract/worker.min.js",
      corePath: "/tesseract-core",
      langPath: "/tessdata",
      gzip: false,
      workerBlobURL: false,
    });
    // Plans are scattered labels, not paragraphs.
    await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    return w;
  })().catch((e: unknown) => {
    worker = null;
    throw e;
  });
  return worker;
}

/**
 * Words with their boxes (image pixels). The lettering is read on its own first: walls, furniture
 * and scan dust around it hide most labels of a furnished plan.
 */
export async function recognizeText(img: RGBAImage): Promise<OcrText[]> {
  return mergeTexts(await readWords(textLayer(img)), await readWords(img));
}

/** Text smaller than ~12 px is upscaled for Tesseract. */
async function readWords(img: RGBAImage): Promise<OcrText[]> {
  const w = await getWorker();
  const up = Math.max(img.width, img.height) < 2200 ? 2 : 1;
  const canvas = document.createElement("canvas");
  canvas.width = img.width * up;
  canvas.height = img.height * up;
  const src = new OffscreenCanvas(img.width, img.height);
  src
    .getContext("2d")!
    .putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const { data } = await w.recognize(canvas, {}, { blocks: true });
  const words = (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
  );
  return words
    .filter((wd) => wd.text.trim())
    .map((wd) => ({
      text: wd.text.trim(),
      x0: wd.bbox.x0 / up,
      y0: wd.bbox.y0 / up,
      x1: wd.bbox.x1 / up,
      y1: wd.bbox.y1 / up,
      confidence: wd.confidence,
    }));
}
