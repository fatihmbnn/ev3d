import type { DArc, DPoint, DSegment, DText, Drawing } from "./drawing";

/** 2D affine [a, b, c, d, e, f] (SVG matrix order). */
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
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

/** SVG transform list → matrix. */
export function parseTransform(s: string | undefined): M {
  let m: M = I;
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  for (const [, fn, args] of s.matchAll(re)) {
    const v = (args ?? "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    let n: M = I;
    if (fn === "matrix" && v.length === 6) n = v as M;
    else if (fn === "translate") n = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
    else if (fn === "scale") n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
    else if (fn === "rotate") {
      const r = ((v[0] ?? 0) * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      n = mul(
        mul([1, 0, 0, 1, cx, cy], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
        [1, 0, 0, 1, -cx, -cy],
      );
    } else if (fn === "skewX") n = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
    else if (fn === "skewY") n = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
    m = mul(m, n);
  }
  return m;
}

interface Style {
  stroke: string;
  fill: string;
  strokeWidth: number;
  layer: string;
}

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, v1, v2] of s.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[k!] = v1 ?? v2 ?? "";
  }
  // Inline style wins over presentation attributes.
  for (const decl of (out.style ?? "").split(";")) {
    const [k, v] = decl.split(":").map((x) => x?.trim());
    if (k && v) out[k] = v;
  }
  return out;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .trim();

/** True for a fill that marks a solid shape (not none, transparent or near white). */
function solidFill(fill: string): boolean {
  const f = fill.trim().toLowerCase();
  if (!f || f === "none" || f === "transparent" || f.startsWith("url(")) return false;
  const hex = f.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join("") : hex[1]!;
    const lum =
      0.299 * parseInt(h.slice(0, 2), 16) +
      0.587 * parseInt(h.slice(2, 4), 16) +
      0.114 * parseInt(h.slice(4, 6), 16);
    return lum < 160;
  }
  return !["white", "#fff", "#ffffff"].includes(f);
}

/** Circle through three points, or null when they are collinear. */
export function circleFrom3(p: DPoint, q: DPoint, r: DPoint): { c: DPoint; r: number } | null {
  const d = 2 * (p.x * (q.y - r.y) + q.x * (r.y - p.y) + r.x * (p.y - q.y));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p.x * p.x + p.y * p.y;
  const s2 = q.x * q.x + q.y * q.y;
  const s3 = r.x * r.x + r.y * r.y;
  const c = {
    x: (s1 * (q.y - r.y) + s2 * (r.y - p.y) + s3 * (p.y - q.y)) / d,
    y: (s1 * (r.x - q.x) + s2 * (p.x - r.x) + s3 * (q.x - p.x)) / d,
  };
  return { c, r: Math.hypot(p.x - c.x, p.y - c.y) };
}

/** Arc from its start, a point in the middle of the sweep and its end. */
export function arcFrom3(p0: DPoint, pm: DPoint, p1: DPoint, layer: string): DArc | null {
  const circle = circleFrom3(p0, pm, p1);
  if (!circle) return null;
  const { c, r } = circle;
  const ang = (p: DPoint) => Math.atan2(p.y - c.y, p.x - c.x);
  const TAU = 2 * Math.PI;
  const ccwFrom = (from: number, to: number) => (((to - from) % TAU) + TAU) % TAU;
  const a0 = ang(p0);
  const a1 = ang(p1);
  // Counter-clockwise (increasing angle) from p0 when the middle point comes before p1;
  // otherwise the arc runs the other way, i.e. counter-clockwise from p1 to p0.
  if (ccwFrom(a0, ang(pm)) < ccwFrom(a0, a1)) return { c, r, a0, a1: a0 + ccwFrom(a0, a1), layer };
  return { c, r, a0: a1, a1: a1 + ccwFrom(a1, a0), layer };
}

/** Builds drawing primitives for one shape (path data already resolved to points). */
class Sink {
  segments: DSegment[] = [];
  arcs: DArc[] = [];
  texts: DText[] = [];
  /** Thinnest visible stroke width seen, to tell thick wall strokes from linework. */
  widths: number[] = [];

  line(a: DPoint, b: DPoint, st: Style, m: M, closedFill: boolean) {
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) return;
    const p = apply(m, a.x, a.y);
    const q = apply(m, b.x, b.y);
    const stroked = st.stroke !== "none" && st.strokeWidth > 0;
    if (closedFill && solidFill(st.fill)) {
      this.segments.push({ a: p, b: q, kind: "wall-edge", layer: st.layer });
      return;
    }
    if (!stroked) return;
    const w = st.strokeWidth * scaleOf(m);
    this.widths.push(w);
    this.segments.push({ a: p, b: q, kind: "detail", width: w, layer: st.layer });
  }
}

/** Path data → points: straight pieces and arcs (A commands, circular cubic curves). */
function walkPath(
  d: string,
  onLine: (a: DPoint, b: DPoint) => void,
  onArc: (p0: DPoint, pm: DPoint, p1: DPoint) => void,
) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let cmd = "";
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) cmd = tokens[i++]!;
    const rel = cmd === cmd.toLowerCase();
    const P = (x: number, y: number) => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    switch (cmd.toUpperCase()) {
      case "M": {
        cur = P(num(), num());
        start = cur;
        cmd = rel ? "l" : "L";
        break;
      }
      case "L": {
        const p = P(num(), num());
        onLine(cur, p);
        cur = p;
        break;
      }
      case "H": {
        const x = num();
        const p = { x: rel ? cur.x + x : x, y: cur.y };
        onLine(cur, p);
        cur = p;
        break;
      }
      case "V": {
        const y = num();
        const p = { x: cur.x, y: rel ? cur.y + y : y };
        onLine(cur, p);
        cur = p;
        break;
      }
      case "Z": {
        onLine(cur, start);
        cur = start;
        break;
      }
      case "C": {
        const c1 = P(num(), num());
        const c2 = P(num(), num());
        const p = P(num(), num());
        const mid = {
          x: 0.125 * cur.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p.x,
          y: 0.125 * cur.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p.y,
        };
        onArc(cur, mid, p);
        cur = p;
        break;
      }
      case "S":
      case "Q": {
        const c = P(num(), num());
        const p = P(num(), num());
        const mid = {
          x: 0.25 * cur.x + 0.5 * c.x + 0.25 * p.x,
          y: 0.25 * cur.y + 0.5 * c.y + 0.25 * p.y,
        };
        onArc(cur, mid, p);
        cur = p;
        break;
      }
      case "T": {
        const p = P(num(), num());
        onLine(cur, p);
        cur = p;
        break;
      }
      case "A": {
        const rx = num();
        const ry = num();
        num(); // x-axis rotation
        const large = num();
        const sweep = num();
        const p = P(num(), num());
        const mid = arcMidpoint(cur, p, rx, ry, large === 1, sweep === 1);
        if (mid) onArc(cur, mid, p);
        else onLine(cur, p);
        cur = p;
        break;
      }
      default:
        i++; // unknown command: skip a token so the loop ends
    }
  }
}

/** Middle point of an SVG elliptical arc treated as circular (rx ≈ ry). */
function arcMidpoint(
  p0: DPoint,
  p1: DPoint,
  rx: number,
  ry: number,
  large: boolean,
  sweep: boolean,
): DPoint | null {
  const r0 = (Math.abs(rx) + Math.abs(ry)) / 2;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9 || r0 <= 0) return null;
  const r = Math.max(r0, d / 2);
  const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
  const mx = (p0.x + p1.x) / 2;
  const my = (p0.y + p1.y) / 2;
  // Centre on the side chosen by the flags (y down: sweep=1 is clockwise on screen).
  const sign = large === sweep ? -1 : 1;
  const c = { x: mx - (sign * h * dy) / d, y: my + (sign * h * dx) / d };
  const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
  let a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  if (sweep) while (a1 < a0) a1 += 2 * Math.PI;
  else while (a1 > a0) a1 -= 2 * Math.PI;
  const am = (a0 + a1) / 2;
  return { x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) };
}

/**
 * SVG text → drawing in SVG user units (Y down). Thick strokes (≥ 3× the usual line width)
 * are wall centre lines, edges of dark filled shapes are wall faces, the rest is linework.
 */
export function readSvg(text: string): Drawing {
  if (!/<svg[\s>]/i.test(text)) throw new Error("SVG okunamadı: <svg> öğesi yok.");
  const sink = new Sink();
  const stack: { m: M; st: Style; tag: string }[] = [
    { m: I, st: { stroke: "none", fill: "#000", strokeWidth: 1, layer: "" }, tag: "root" },
  ];
  const tagRe = /<(\/?)([\w:-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let textBuf: { x: number; y: number; m: M; layer: string; parts: string[] } | null = null;
  for (const match of text.replace(/<!--[\s\S]*?-->/g, "").matchAll(tagRe)) {
    const [, close, rawName, rawAttrs, selfClose, chars] = match;
    if (chars !== undefined) {
      if (textBuf) textBuf.parts.push(chars);
      continue;
    }
    const name = rawName!.toLowerCase().replace(/^svg:/, "");
    if (close) {
      if (name === "text" && textBuf) {
        const t = decode(textBuf.parts.join(""));
        if (t)
          sink.texts.push({
            ...apply(textBuf.m, textBuf.x, textBuf.y),
            text: t,
            layer: textBuf.layer,
          });
        textBuf = null;
      }
      if (stack.length > 1 && stack[stack.length - 1]!.tag === name) stack.pop();
      continue;
    }
    if (name.startsWith("?") || name.startsWith("!")) continue;
    const a = attrs(rawAttrs ?? "");
    const parent = stack[stack.length - 1]!;
    const m = mul(parent.m, parseTransform(a.transform));
    const st: Style = {
      stroke: a.stroke ?? parent.st.stroke,
      fill: a.fill ?? parent.st.fill,
      strokeWidth:
        a["stroke-width"] != null ? parseFloat(a["stroke-width"]) : parent.st.strokeWidth,
      layer:
        name === "g"
          ? (a["inkscape:label"] ?? a.id ?? a.class ?? parent.st.layer)
          : parent.st.layer,
    };
    const num = (k: string) => parseFloat(a[k] ?? "0") || 0;
    switch (name) {
      case "line":
        sink.line({ x: num("x1"), y: num("y1") }, { x: num("x2"), y: num("y2") }, st, m, false);
        break;
      case "polyline":
      case "polygon": {
        const v = (a.points ?? "")
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number);
        const pts: DPoint[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push({ x: v[i]!, y: v[i + 1]! });
        const closed = name === "polygon";
        for (let i = 0; i + 1 < pts.length; i++) sink.line(pts[i]!, pts[i + 1]!, st, m, closed);
        if (closed && pts.length > 2) sink.line(pts[pts.length - 1]!, pts[0]!, st, m, true);
        break;
      }
      case "rect": {
        const x = num("x");
        const y = num("y");
        const w = num("width");
        const h = num("height");
        const p = [
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
        ];
        for (let i = 0; i < 4; i++) sink.line(p[i]!, p[(i + 1) % 4]!, st, m, true);
        break;
      }
      case "path": {
        const closed = /z\s*$/i.test((a.d ?? "").trim());
        walkPath(
          a.d ?? "",
          (p, q) => sink.line(p, q, st, m, closed),
          (p0, pm, p1) => {
            const arc = arcFrom3(
              apply(m, p0.x, p0.y),
              apply(m, pm.x, pm.y),
              apply(m, p1.x, p1.y),
              st.layer,
            );
            if (arc) sink.arcs.push(arc);
          },
        );
        break;
      }
      case "text":
        textBuf = { x: num("x"), y: num("y"), m, layer: st.layer, parts: [] };
        break;
      default:
        break;
    }
    if (
      !selfClose &&
      !["line", "polyline", "polygon", "rect", "path", "circle", "ellipse", "image"].includes(name)
    ) {
      stack.push({ m, st, tag: name });
    }
  }
  promoteWallStrokes(sink.segments, sink.widths);
  return {
    segments: sink.segments,
    arcs: sink.arcs,
    texts: sink.texts,
    yUp: false,
    unitsPerMetre: null,
  };
}

/** Marks strokes at least 3× the typical (thinnest common) line width as wall centre lines. */
export function promoteWallStrokes(segments: DSegment[], widths: readonly number[]) {
  if (!widths.length) return;
  const sorted = [...widths].sort((a, b) => a - b);
  const thin = sorted[Math.floor(sorted.length * 0.1)]!;
  for (const s of segments) {
    if (s.kind === "detail" && (s.width ?? 0) >= Math.max(thin * 3, 1e-6)) s.kind = "wall-stroke";
  }
}
