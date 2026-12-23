import { skeletonSegments, type PxSegment } from "./graph";
import { findOpenings, type PxOpening } from "./openings";
import { detectPaper, warpQuad } from "./paper";
import {
  binarizeInk,
  binarizeThin,
  distanceTransform,
  downscale,
  toGray,
  type Raster,
  type RGBAImage,
} from "./raster";
import {
  buildLines,
  dominantAngle,
  extendToMask,
  linesToSegments,
  rotateSegments,
  snapAxes,
  snapEnds,
  bridgeFreeEnds,
  dropShadowLines,
} from "./regularize";
import { zhangSuen } from "./skeleton";
import { classicWallMask } from "./wallMask";

/** Result of the classic (non-ML) wall analysis, all in pixels of `image`. */
export interface ClassicResult {
  /** The image the coordinates refer to (perspective-corrected when a photo was detected). */
  image: RGBAImage;
  /** Paper corners in the original image when the photo was rectified. */
  paper: { x: number; y: number }[] | null;
  /** Grey version of `image` (for OCR and ML). */
  gray: Raster;
  /** Dark-ink mask of `gray`. */
  ink: Raster;
  /** Wall mask (thick strokes only). */
  wallMask: Raster;
  /** Rotation applied to the segments (radians) to undo a slightly rotated drawing. */
  deskew: number;
  /** Wall centrelines (deskewed). */
  segments: PxSegment[];
  openings: PxOpening[];
  /** Typical thickness of the outer walls (px). */
  wallThickness: number;
}

export interface Progress {
  (step: string, fraction: number): void;
}

/** Image → (rectified) grey + ink masks. Shared by the classic and ML channels. */
export function prepareImage(input: RGBAImage, onProgress?: Progress) {
  onProgress?.("Görüntü hazırlanıyor", 0.02);
  let image = input;
  let gray = toGray(image);
  const paper = detectPaper(gray);
  if (paper) {
    onProgress?.("Perspektif düzeltiliyor", 0.05);
    image = warpQuad(image, paper);
    gray = toGray(image);
  }
  // Very large photos are analysed at ≤ 2000 px; coordinates are mapped back to `image`.
  const { image: work, factor } = downscale(gray, 2000);
  const ink = binarizeInk(work);
  const thin = binarizeThin(work);
  return { image, paper, gray, work, factor, ink, thin };
}

/** Wall mask → deskewed, regularized centreline segments and bridged openings (work pixels). */
export function vectorizeWalls(
  wallMask: Raster,
  ink: Raster,
  maxHalfWidth: number,
  solidGlass = false,
) {
  // `ink` here is the thin-line evidence mask used to classify openings.
  const dist = distanceTransform(wallMask);
  const skeleton = zhangSuen(wallMask);
  const raw = skeletonSegments(skeleton, dist, { epsilon: 2, minLength: 3 });
  const deskewRaw = dominantAngle(raw);
  const deskew = Math.abs(deskewRaw) < (0.25 * Math.PI) / 180 ? 0 : -deskewRaw;
  const T = Math.max(4, 2 * maxHalfWidth);
  const maskFrame = deskew ? rotateRaster(wallMask, deskew) : wallMask;
  let segs = extendToMask(snapAxes(rotateSegments(raw, deskew)), maskFrame);
  const lines = buildLines(segs, T * 0.9);
  // Openings are classified on the ink of the deskewed frame, so rotate a sampler: for small
  // angles the ink raster is rotated by resampling.
  const inkFrame = deskew ? rotateRaster(ink, deskew) : ink;
  const openings = findOpenings(lines, inkFrame, {
    wallThickness: T,
    wallMask: maskFrame,
    solidGlass,
  });
  segs = snapEnds(linesToSegments(lines), T * 0.6);
  segs = dropShadowLines(segs, T);
  // Coloured text fragments are thin strokes that touch nothing, or stick out of a wall by less
  // than its thickness: they must not be bridged into walls.
  segs = segs.filter((s) => {
    const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    if (s.thickness >= T * 0.6 || L >= 3 * T) return true;
    const joined = (p: { x: number; y: number }) =>
      segs.some((o) => o !== s && nearSegment(p, o, T * 0.6));
    if (L < 1.5 * T) return joined(s.a) && joined(s.b);
    return segs.some((o) => o !== s && crossesOrTouches(s, o, T * 0.6));
  });
  segs = bridgeFreeEnds(segs, T * 0.6, T * 7, T * 12);
  // Bridging lengthens broken hairlines next to walls: drop them again at full length.
  segs = dropShadowLines(segs, T);
  // Drop short leftovers that touch no other wall (text strokes that survived); short stubs at
  // junctions (wall pieces beside a doorway) stay.
  const touches = (s: PxSegment) =>
    segs.some((o) => o !== s && [s.a, s.b].some((p) => nearSegment(p, o, T * 0.6)));
  segs = segs.filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) >= T * 1.2 || touches(s));
  // Bumps on a wall (a bed or a cabinet drawn against it, an unsteady pen): shorter than the wall
  // is thick and leading nowhere.
  const joined = (p: { x: number; y: number }, s: PxSegment) =>
    segs.some((o) => o !== s && nearSegment(p, o, T * 0.3));
  segs = segs.filter(
    (s) =>
      Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) >= T * 0.8 || (joined(s.a, s) && joined(s.b, s)),
  );
  return { segments: segs, openings, deskew, wallThickness: T };
}

export function analyzeClassic(input: RGBAImage, onProgress?: Progress): ClassicResult {
  const prep = prepareImage(input, onProgress);
  onProgress?.("Duvarlar ayıklanıyor", 0.1);
  const wm = classicWallMask(prep.ink);
  onProgress?.("Duvarlar vektörleştiriliyor", 0.2);
  const v = vectorizeWalls(wm.mask, prep.thin, wm.maxHalfWidth);
  const f = 1 / prep.factor;
  const scaleSeg = (s: PxSegment): PxSegment => ({
    a: { x: s.a.x * f, y: s.a.y * f },
    b: { x: s.b.x * f, y: s.b.y * f },
    thickness: s.thickness * f,
  });
  return {
    image: prep.image,
    paper: prep.paper,
    gray: prep.work,
    ink: prep.ink,
    wallMask: wm.mask,
    deskew: v.deskew,
    segments: v.segments.map(scaleSeg),
    openings: v.openings.map((o) => ({ ...o, c: o.c * f, s: o.s * f, e: o.e * f })),
    wallThickness: v.wallThickness * f,
  };
}

/** Rotates a 0/1 raster about the origin by `angle` (nearest neighbour), same canvas size. */
export function rotateRaster(r: Raster, angle: number): Raster {
  const { width: w, height: h } = r;
  const out = new Uint8Array(w * h);
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.round(x * c - y * s);
      const sy = Math.round(x * s + y * c);
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) out[y * w + x] = r.data[sy * w + sx]!;
    }
  }
  return { width: w, height: h, data: out };
}

const crossesOrTouches = (s: PxSegment, o: PxSegment, tol: number) =>
  nearSegment(s.a, o, tol) ||
  nearSegment(s.b, o, tol) ||
  nearSegment(o.a, s, tol) ||
  nearSegment(o.b, s, tol);

function nearSegment(p: { x: number; y: number }, s: PxSegment, tol: number): boolean {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / L2));
  return Math.hypot(p.x - (s.a.x + t * dx), p.y - (s.a.y + t * dy)) <= tol;
}
