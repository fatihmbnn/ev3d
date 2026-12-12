import type { Plan } from "@ev3d/plan-core";
import { prepareImage, vectorizeWalls, type Progress } from "./classic";
import type { PxSegment } from "./graph";
import { maskSupport } from "./ml";
import { dimensionLabels, roomLabels, scaleFromDimensions, type OcrText } from "./ocr/parse";
import type { PxOpening } from "./openings";
import { distanceTransform, type Raster, type RGBAImage } from "./raster";
import { axisOf, rotatePoint, segLength } from "./regularize";
import { buildPlan, scaleFromDoors, type PxWall } from "./toPlan";
import { classicWallMask, removeSmallComponents } from "./wallMask";

export type ChannelStatus = "ok" | "off" | "unavailable" | "failed";

/** Wall segmentation network: grey work image → 0/1 wall mask of the same size, or null. */
export type WallSegmenter = (gray: Raster) => Promise<Raster | null>;

export interface Geometry {
  /** Image the coordinates refer to (perspective-corrected when a photo was detected). */
  image: RGBAImage;
  paper: { x: number; y: number }[] | null;
  deskew: number;
  walls: PxWall[];
  openings: PxOpening[];
  wallThickness: number;
  ml: ChannelStatus;
  mlMessage?: string;
}

/** Confidence levels (doc §7: < 0.6 is highlighted in the editor). */
export const CONFIDENCE = { both: 0.9, classicLong: 0.7, single: 0.5 } as const;

/**
 * Classic CV walls, checked against the ML wall mask when the model is available: walls both
 * channels see get high confidence, walls only one channel sees stay low (yellow). Without the
 * model the analysis continues with the classic channel alone.
 */
export async function analyzeGeometry(
  input: RGBAImage,
  opts: { segmentWalls?: WallSegmenter; onProgress?: Progress } = {},
): Promise<Geometry> {
  const onProgress = opts.onProgress;
  const prep = prepareImage(input, onProgress);
  onProgress?.("Duvarlar ayıklanıyor", 0.1);
  const wm = classicWallMask(prep.ink);
  onProgress?.("Duvarlar vektörleştiriliyor", 0.2);
  const v = vectorizeWalls(wm.mask, prep.thin, wm.maxHalfWidth);
  const T = v.wallThickness;

  let ml: ChannelStatus = opts.segmentWalls ? "ok" : "off";
  let mlMessage: string | undefined;
  let mlMask: Raster | null = null;
  if (opts.segmentWalls) {
    onProgress?.("Yapay zekâ duvar maskesi", 0.3);
    try {
      mlMask = await opts.segmentWalls(prep.work);
      if (!mlMask) ml = "unavailable";
    } catch (e) {
      ml = "failed";
      mlMessage = e instanceof Error ? e.message : String(e);
    }
  }

  // Work-frame point of a deskewed segment point.
  const toWork = (p: { x: number; y: number }) => rotatePoint(p, -v.deskew);
  let walls: PxWall[] = v.segments.map((s) => {
    const long = segLength(s) >= 2 * T;
    let confidence: number = long ? CONFIDENCE.classicLong : CONFIDENCE.single;
    if (mlMask) {
      const sup = maskSupport(mlMask, toWork(s.a), toWork(s.b), Math.ceil(T / 2) + 2);
      confidence = sup >= 0.6 ? CONFIDENCE.both : CONFIDENCE.single;
    }
    return { ...s, confidence };
  });

  if (mlMask) {
    // Walls only the model sees (faint or coloured walls the threshold missed): added, yellow.
    const cleaned = removeSmallComponents(mlMask, Math.max(12, 2 * T));
    const dt = distanceTransform(cleaned);
    const half: number[] = [];
    for (let i = 0; i < dt.length; i++) if (dt[i]! >= 1) half.push(dt[i]!);
    half.sort((a, b) => a - b);
    const maxHalf = half.length ? half[Math.floor(half.length * 0.95)]! : 0;
    if (maxHalf >= 1.5) {
      const mv = vectorizeWalls(cleaned, prep.thin, maxHalf);
      for (const s of mv.segments) {
        if (segLength(s) < 2 * T) continue;
        const a = rotatePoint(s.a, -mv.deskew);
        const b = rotatePoint(s.b, -mv.deskew);
        if (maskSupport(wm.mask, a, b, Math.ceil(T / 2) + 2) >= 0.3) continue;
        walls.push({
          a: rotatePoint(a, v.deskew),
          b: rotatePoint(b, v.deskew),
          thickness: s.thickness,
          confidence: CONFIDENCE.single,
        });
      }
    }
  }

  const f = 1 / prep.factor;
  const scalePt = (p: { x: number; y: number }) => ({ x: p.x * f, y: p.y * f });
  walls = walls.map((w) => ({
    ...w,
    a: scalePt(w.a),
    b: scalePt(w.b),
    thickness: w.thickness * f,
  }));
  return {
    image: prep.image,
    paper: prep.paper,
    deskew: v.deskew,
    walls,
    openings: v.openings.map((o) => ({ ...o, c: o.c * f, s: o.s * f, e: o.e * f })),
    wallThickness: T * f,
    ml,
    mlMessage,
  };
}

export type ScaleSource = "dimensions" | "doors" | "thickness";

export interface AnalysisReport {
  ml: ChannelStatus;
  ocr: ChannelStatus;
  scale: { source: ScaleSource; pixelsPerMeter: number; matches?: number };
  walls: number;
  lowConfidenceWalls: number;
  namedRooms: number;
}

/** Geometry + OCR texts (image pixels) → PlanJSON, warnings and a channel report. */
export function finishPlan(
  geo: Geometry,
  opts: {
    texts?: OcrText[] | null;
    ocr?: ChannelStatus;
    fileName: string;
    backgroundImage?: string;
    name?: string;
  },
): { plan: Plan; warnings: string[]; report: AnalysisReport } {
  const rot = (t: OcrText): OcrText => {
    const c = rotatePoint({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 }, geo.deskew);
    const hw = (t.x1 - t.x0) / 2;
    const hh = (t.y1 - t.y0) / 2;
    return { ...t, x0: c.x - hw, x1: c.x + hw, y0: c.y - hh, y1: c.y + hh };
  };
  const texts = (opts.texts ?? []).map(rot);
  const vertical = (s: PxSegment) => axisOf(s) === "v";
  const horizontal = (s: PxSegment) => axisOf(s) === "h";
  const xs = geo.walls.filter(vertical).map((s) => (s.a.x + s.b.x) / 2);
  const ys = geo.walls.filter(horizontal).map((s) => (s.a.y + s.b.y) / 2);
  const doors = scaleFromDoors(geo.openings);
  const dims =
    xs.length && ys.length
      ? scaleFromDimensions(dimensionLabels(texts), xs, ys, { hint: doors })
      : null;
  const scale: AnalysisReport["scale"] = dims
    ? { source: "dimensions", pixelsPerMeter: dims.pixelsPerMeter, matches: dims.matches }
    : doors
      ? { source: "doors", pixelsPerMeter: doors }
      : { source: "thickness", pixelsPerMeter: geo.wallThickness / 0.25 };

  const labels = roomLabels(texts);
  const { plan, warnings } = buildPlan({
    walls: geo.walls,
    openings: geo.openings,
    pixelsPerMeter: scale.pixelsPerMeter,
    wallThickness: geo.wallThickness,
    labels,
    fileName: opts.fileName,
    backgroundImage: opts.backgroundImage,
    deskew: geo.deskew,
    name: opts.name,
  });

  const notes: string[] = [];
  if (geo.ml === "unavailable" || geo.ml === "failed")
    notes.push("Yapay zekâ modeli yüklenemedi; analiz klasik yöntem ve OCR ile yapıldı.");
  if (scale.source === "doors")
    notes.push(
      "Ölçek kapı genişliğinden (90 cm) tahmin edildi; bilinen bir ölçüyle kalibre et (K).",
    );
  if (scale.source === "thickness")
    notes.push("Ölçek bulunamadı, duvar kalınlığından tahmin edildi; mutlaka kalibre et (K).");
  const low = geo.walls.filter((w) => w.confidence < 0.6).length;
  if (low) notes.push(`${low} duvar düşük güvenli (sarı): kontrol et.`);
  const ocr = opts.ocr ?? (opts.texts ? "ok" : "off");
  return {
    plan,
    warnings: [...notes, ...warnings],
    report: {
      ml: geo.ml,
      ocr,
      scale,
      walls: geo.walls.length,
      lowConfidenceWalls: low,
      namedRooms: labels.length,
    },
  };
}

/** Whole pipeline in one call (Node tests, scoring). */
export async function analyzeImage(
  input: RGBAImage,
  opts: {
    fileName: string;
    segmentWalls?: WallSegmenter;
    recognize?: (image: RGBAImage) => Promise<OcrText[]>;
    onProgress?: Progress;
  },
) {
  const geo = await analyzeGeometry(input, opts);
  let texts: OcrText[] | null = null;
  let ocr: ChannelStatus = "off";
  if (opts.recognize) {
    try {
      texts = await opts.recognize(geo.image);
      ocr = "ok";
    } catch {
      ocr = "failed";
    }
  }
  return { geometry: geo, ...finishPlan(geo, { texts, ocr, fileName: opts.fileName }) };
}
