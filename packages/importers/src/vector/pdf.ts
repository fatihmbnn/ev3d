import { promoteWallStrokes, arcFrom3 } from "./svg";
import type { DArc, DPoint, DSegment, DText, Drawing } from "./drawing";

/** The pdf.js operator numbers this reader uses (pdfjs `OPS`). */
export interface PdfOps {
  save: number;
  restore: number;
  transform: number;
  setLineWidth: number;
  setGState: number;
  setFillRGBColor: number;
  constructPath: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  paintImageXObject: number;
  paintInlineImageXObject: number;
  paintImageMaskXObject: number;
  stroke: number;
  closeStroke: number;
  fill: number;
  eoFill: number;
  fillStroke: number;
  eoFillStroke: number;
  closeFillStroke: number;
  closeEOFillStroke: number;
}

export interface PdfOperatorList {
  fnArray: ArrayLike<number>;
  argsArray: readonly unknown[];
}

export interface PdfTextItem {
  str: string;
  transform: number[];
  width?: number;
}

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: M, x: number, y: number): DPoint => ({
  x: m[0] * x + m[2] * y + m[4],
  y: m[1] * x + m[3] * y + m[5],
});
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** pdf.js path codes inside constructPath data (DrawOPS). */
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUAD = 3;
const CLOSE = 4;

function darkFill(args: unknown): boolean {
  const v = Array.isArray(args) ? args : [args];
  let rgb: number[] | null = null;
  if (typeof v[0] === "string") {
    const h = (v[0] as string).replace("#", "");
    if (h.length === 6) rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if (v.length >= 3 && v.every((x) => typeof x === "number")) {
    const nums = v as number[];
    rgb = nums.slice(0, 3).map((x) => (Math.max(...nums.slice(0, 3)) <= 1 ? x * 255 : x));
  }
  if (!rgb) return true;
  return 0.299 * rgb[0]! + 0.587 * rgb[1]! + 0.114 * rgb[2]! < 160;
}

export interface PdfPageDrawing {
  drawing: Drawing;
  /** Number of straight path pieces: few pieces plus an image means a scanned page. */
  pathPieces: number;
  hasImage: boolean;
}

/**
 * pdf.js operator list + text content of one page → drawing in PDF user space (points, Y up).
 * Thick strokes are wall centre lines, outlines of dark filled shapes are wall faces.
 */
export function pdfOpsToDrawing(
  ops: PdfOperatorList,
  OPS: PdfOps,
  text: readonly PdfTextItem[],
): PdfPageDrawing {
  const segments: DSegment[] = [];
  const arcs: DArc[] = [];
  const widths: number[] = [];
  let hasImage = false;
  let pieces = 0;

  interface State {
    m: M;
    lw: number;
    dark: boolean;
  }
  let st: State = { m: [1, 0, 0, 1, 0, 0], lw: 1, dark: true };
  const stack: State[] = [];

  const paint = new Map<number, { stroke: boolean; fill: boolean }>([
    [OPS.stroke, { stroke: true, fill: false }],
    [OPS.closeStroke, { stroke: true, fill: false }],
    [OPS.fill, { stroke: false, fill: true }],
    [OPS.eoFill, { stroke: false, fill: true }],
    [OPS.fillStroke, { stroke: true, fill: true }],
    [OPS.eoFillStroke, { stroke: true, fill: true }],
    [OPS.closeFillStroke, { stroke: true, fill: true }],
    [OPS.closeEOFillStroke, { stroke: true, fill: true }],
  ]);

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]!;
    const args = ops.argsArray[i] as unknown[] | null;
    switch (fn) {
      case OPS.save:
        stack.push({ ...st });
        break;
      case OPS.restore:
        st = stack.pop() ?? st;
        break;
      case OPS.transform:
        st = { ...st, m: mul(st.m, args as unknown as M) };
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...st });
        const fm = args?.[0];
        if (Array.isArray(fm) && fm.length === 6) st = { ...st, m: mul(st.m, fm as M) };
        break;
      }
      case OPS.paintFormXObjectEnd:
        st = stack.pop() ?? st;
        break;
      case OPS.setLineWidth:
        st = { ...st, lw: Number(args?.[0]) || 0 };
        break;
      case OPS.setGState:
        for (const entry of (args?.[0] as [string, unknown][] | undefined) ?? []) {
          if (entry[0] === "LW") st = { ...st, lw: Number(entry[1]) || 0 };
        }
        break;
      case OPS.setFillRGBColor:
        st = { ...st, dark: darkFill(args) };
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        hasImage = true;
        break;
      case OPS.constructPath: {
        const mode = paint.get(args?.[0] as number);
        const data = (args?.[1] as ArrayLike<number>[] | undefined)?.[0];
        if (!mode || !data) break;
        const asWallFace = mode.fill && st.dark;
        const w = st.lw * scaleOf(st.m);
        if (!asWallFace && !mode.stroke) break;
        const line = (a: DPoint, b: DPoint) => {
          if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) return;
          pieces++;
          if (asWallFace) segments.push({ a, b, kind: "wall-edge", layer: "" });
          else {
            widths.push(w);
            segments.push({ a, b, kind: "detail", width: w, layer: "" });
          }
        };
        const P = (x: number, y: number) => apply(st.m, x, y);
        let cur: DPoint = { x: 0, y: 0 };
        let start: DPoint = cur;
        let j = 0;
        while (j < data.length) {
          const code = data[j++]!;
          if (code === MOVE) {
            cur = P(data[j]!, data[j + 1]!);
            start = cur;
            j += 2;
          } else if (code === LINE) {
            const p = P(data[j]!, data[j + 1]!);
            line(cur, p);
            cur = p;
            j += 2;
          } else if (code === CURVE) {
            const c1 = P(data[j]!, data[j + 1]!);
            const c2 = P(data[j + 2]!, data[j + 3]!);
            const p = P(data[j + 4]!, data[j + 5]!);
            const mid = {
              x: 0.125 * cur.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p.x,
              y: 0.125 * cur.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p.y,
            };
            if (!asWallFace) {
              const arc = arcFrom3(cur, mid, p, "");
              if (arc) arcs.push(arc);
            }
            cur = p;
            j += 6;
          } else if (code === QUAD) {
            const c = P(data[j]!, data[j + 1]!);
            const p = P(data[j + 2]!, data[j + 3]!);
            const mid = {
              x: 0.25 * cur.x + 0.5 * c.x + 0.25 * p.x,
              y: 0.25 * cur.y + 0.5 * c.y + 0.25 * p.y,
            };
            if (!asWallFace) {
              const arc = arcFrom3(cur, mid, p, "");
              if (arc) arcs.push(arc);
            }
            cur = p;
            j += 4;
          } else if (code === CLOSE) {
            line(cur, start);
            cur = start;
          } else break; // unknown code: stop reading this path
        }
        break;
      }
      default:
        break;
    }
  }
  promoteWallStrokes(segments, widths);
  // Consecutive Bézier pieces of one door swing come as separate arcs: merge those that share
  // a centre and radius.
  const merged = mergeArcs(arcs);
  const texts: DText[] = text
    .filter((t) => t.str.trim())
    .map((t) => ({
      x: t.transform[4]! + ((t.width ?? 0) / 2) * Math.sign(t.transform[0] || 1),
      y: t.transform[5]! + Math.abs(t.transform[3] ?? 0) * 0.35,
      text: t.str.trim(),
      layer: "",
    }));
  return {
    drawing: { segments, arcs: merged, texts, yUp: true, unitsPerMetre: null },
    pathPieces: pieces,
    hasImage,
  };
}

/** Joins arcs that continue each other on the same circle (Bézier approximations). */
export function mergeArcs(arcs: readonly DArc[]): DArc[] {
  const out: DArc[] = [];
  for (const a of arcs) {
    const prev = out.find(
      (o) =>
        Math.hypot(o.c.x - a.c.x, o.c.y - a.c.y) < 0.02 * o.r &&
        Math.abs(o.r - a.r) < 0.02 * o.r &&
        (Math.abs(angleDiff(o.a1, a.a0)) < 0.05 || Math.abs(angleDiff(a.a1, o.a0)) < 0.05),
    );
    if (!prev) {
      out.push({ ...a });
      continue;
    }
    if (Math.abs(angleDiff(prev.a1, a.a0)) < 0.05) prev.a1 += a.a1 - a.a0;
    else prev.a0 -= a.a1 - a.a0;
  }
  return out;
}

const angleDiff = (p: number, q: number) => {
  let d = (p - q) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/** A page is "scanned" when it is mostly an image with almost no vector linework. */
export const isRasterPage = (p: PdfPageDrawing) => p.hasImage && p.pathPieces < 40;
