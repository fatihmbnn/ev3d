import type { Room } from "@ev3d/plan-core";

/** An OCR word or phrase with its box in image pixels. */
export interface OcrText {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
  /** Text was read from the 90°-rotated pass (runs vertically in the image). */
  vertical?: boolean;
  /** Already a whole text line (vision model): not grouped with neighbouring words. */
  line?: boolean;
}

const lowerTr = (s: string) => s.toLocaleLowerCase("tr-TR");
/** Lower case, Turkish letters folded to ASCII, punctuation removed: "Y.ODASI" → "yodasi". */
export function foldText(s: string): string {
  return lowerTr(s)
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Room words (folded, spaces removed) → canonical Turkish name and type. */
const ROOM_WORDS: [RegExp, string, Room["type"]][] = [
  // Specific names first: plans use their own words and abbreviations ("O.ODASI", "EBVY.").
  [/^(oodasi|oturmaodasi|oturma|livingroom|living)$/, "Oturma Odası", "living"],
  [/^(salon|misafirodasi)$/, "Salon", "living"],
  [
    /^(ebvyyatakod|ebvyyatakodasi|ebvyyodasi|ebeveynyatakodasi|ebeveynyatakod|ebeveynodasi|ebeveyn|eyatakodasi|masteryatakodasi)$/,
    "Ebeveyn Yatak Odası",
    "bedroom",
  ],
  [/^(cocukodasi|cocukod|codasi|cocuk|gencodasi)$/, "Çocuk Odası", "bedroom"],
  [/^(yatakodasi|yatakod|yodasi|yatak|bedroom)$/, "Yatak Odası", "bedroom"],
  [/^(mutfak|kitchen|acikmutfak|amerikanmutfak)$/, "Mutfak", "kitchen"],
  [
    /^(eb[vw]y?banyo|eb[vw]y?banyosu|ebevbanyo|ebeveynbanyo|ebeveynbanyosu|ebanyo)$/,
    "Ebeveyn Banyosu",
    "bathroom",
  ],
  [/^(banyo|bathroom|bath)$/, "Banyo", "bathroom"],
  [/^(dus|dusakabin|shower)$/, "Duş", "bathroom"],
  [/^(lv|lavabo)$/, "Lavabo", "wc"],
  [/^(wc|tuvalet|toilet)$/, "WC", "wc"],
  [/^(gholu|ghol|geceholu|gecehol)$/, "Gece Holü", "hall"],
  [/^(antre|entre|giris)$/, "Antre", "hall"],
  [/^(hol|holu|koridor|hall|corridor)$/, "Hol", "hall"],
  [/^(balkon|balcony)$/, "Balkon", "balcony"],
  [/^(teras|terrace)$/, "Teras", "balcony"],
  [/^(kiler|depo|storage)$/, "Depo", "storage"],
  [/^(vestiyer)$/, "Vestiyer", "storage"],
  [/^(soyunmaalani|soyunma|giyinmeodasi|giyinmealani|giyinme)$/, "Soyunma Alanı", "other"],
  [/^(calismaodasi|calisma|ofis)$/, "Çalışma Odası", "other"],
];

const LONG_NAMES: [string, string, Room["type"]][] = [
  ["ebeveynyatakodasi", "Ebeveyn Yatak Odası", "bedroom"],
  ["ebeveynbanyosu", "Ebeveyn Banyosu", "bathroom"],
];

/** "Y.ODASI 2" → { name: "Yatak Odası 2", type: "bedroom" }; null when not a room word. */
export function roomFromText(text: string): { name: string; type: Room["type"] } | null {
  const folded = foldText(text);
  const num = folded.match(/(\d+)\s*$/);
  const key = folded.replace(/\d+/g, "").replace(/\s+/g, "");
  if (!key) return null;
  for (const [re, name, type] of ROOM_WORDS) {
    if (re.test(key)) return { name: num ? `${name} ${num[1]}` : name, type };
  }
  // A long name with its start or end lost ("EYN YATAK OD." under a furniture line).
  const whole = key.length >= 8 && LONG_NAMES.find(([full]) => full.includes(key));
  if (whole) return { name: whole[1], type: whole[2] };
  return null;
}

/**
 * Length in metres from a dimension label: "4,20", "4.20 m", "420", "420 cm", "3.5m".
 * Areas ("16,0 m²"), bare small integers ("2") and out-of-range values give null.
 */
export function parseDimension(text: string): number | null {
  const t = text
    .replace(/\s+/g, "")
    .replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, "0")
    .toLowerCase();
  if (isAreaText(text)) return null;
  let m = t.match(/^(\d{1,2})[.,](\d{1,2})(m)?$/);
  if (m) {
    const v = Number(`${m[1]}.${m[2]}`);
    return v >= 0.3 && v <= 30 ? v : null;
  }
  m = t.match(/^(\d{2,4})(cm)?$/);
  if (m) {
    const cm = Number(m[1]);
    return cm >= 30 && cm <= 3000 ? cm / 100 : null;
  }
  m = t.match(/^(\d{1,2})m$/);
  if (m) {
    const v = Number(m[1]);
    return v >= 1 && v <= 30 ? v : null;
  }
  return null;
}

/** "16,0 m²", also as OCR reads it: "16,0 mi", "16,0 m2", "16 m?", "8,1 m*". */
export const isAreaText = (text: string) =>
  /\d\s*([.,]\s*\d+)?\s*(m\s*[²2i?*t]|m\^2)\s*$/i.test(text.trim());

/** Joins words on the same text line ("Yatak" + "Odası" + "1") into phrases. */
export function groupWords(words: readonly OcrText[]): OcrText[] {
  const sorted = [...words].sort((a, b) => a.x0 - b.x0);
  const out: OcrText[] = [];
  for (const w of sorted) {
    if (w.line) {
      out.push({ ...w });
      continue;
    }
    const h = w.y1 - w.y0;
    const last = out.find(
      (p) =>
        !p.line &&
        !!p.vertical === !!w.vertical &&
        Math.abs((p.y0 + p.y1) / 2 - (w.y0 + w.y1) / 2) < h * 0.5 &&
        w.x0 - p.x1 < h * 0.9 &&
        w.x0 >= p.x0,
    );
    if (last) {
      last.text = `${last.text} ${w.text}`;
      last.x1 = Math.max(last.x1, w.x1);
      last.y0 = Math.min(last.y0, w.y0);
      last.y1 = Math.max(last.y1, w.y1);
      last.confidence = Math.min(last.confidence, w.confidence);
    } else out.push({ ...w });
  }
  return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

export interface DimensionLabel {
  metres: number;
  x: number;
  y: number;
  /** Measures along x (text runs horizontally) or y. */
  axis: "x" | "y";
}

export function dimensionLabels(texts: readonly OcrText[]): DimensionLabel[] {
  const out: DimensionLabel[] = [];
  // Group first: the area unit is often a separate word ("16,0" + "mi").
  const phrases = groupWords(texts);
  const names = phrases.filter((t) => roomFromText(t.text));
  /** The number under a room's name is its area, even when the "²" was lost ("10,0 m"). */
  const underName = (t: OcrText) =>
    names.some((n) => {
      const h = Math.max(n.y1 - n.y0, t.y1 - t.y0);
      return (
        (t.y0 + t.y1) / 2 > (n.y0 + n.y1) / 2 && t.y0 - n.y1 < 1.5 * h && t.x1 > n.x0 && t.x0 < n.x1
      );
    });
  for (const t of phrases) {
    if (t.confidence < 50 || isAreaText(t.text) || underName(t)) continue;
    const m = parseDimension(t.text);
    if (m === null) continue;
    out.push({
      metres: m,
      x: (t.x0 + t.x1) / 2,
      y: (t.y0 + t.y1) / 2,
      axis: t.vertical ? "y" : "x",
    });
  }
  return out;
}

/**
 * Pixels per metre from dimension labels. Dimension chains measure between wall centrelines, so
 * a label at x = c with value v matches a span [xi, xj] between wall coordinates whose midpoint
 * is at c; ppm = (xj − xi) / v.
 *
 * Room areas often lose their "²" in OCR ("15,0 m") and look like lengths, so matches are
 * clustered (±10 %) and picked in this order: labels outside the walls' bounding box (real
 * dimension chains), then the cluster agreeing with `hint` (scale from door widths), then the
 * largest cluster. A single label is never enough.
 */
export function scaleFromDimensions(
  dims: readonly DimensionLabel[],
  wallXs: readonly number[],
  wallYs: readonly number[],
  opts: { hint?: number | null } = {},
): { pixelsPerMeter: number; matches: number } | null {
  const bx0 = Math.min(...wallXs);
  const bx1 = Math.max(...wallXs);
  const by0 = Math.min(...wallYs);
  const by1 = Math.max(...wallYs);
  const candidates: { ppm: number; outside: boolean }[] = [];
  for (const d of dims) {
    const coords = [...new Set((d.axis === "x" ? wallXs : wallYs).map((v) => Math.round(v)))].sort(
      (a, b) => a - b,
    );
    const c = d.axis === "x" ? d.x : d.y;
    let best: { ppm: number; err: number } | null = null;
    for (let i = 0; i < coords.length; i++) {
      for (let j = i + 1; j < coords.length; j++) {
        const a = coords[i]!;
        const b = coords[j]!;
        if (c < a || c > b) continue;
        const span = b - a;
        const err = Math.abs((a + b) / 2 - c) / span;
        if (err < 0.12 && (!best || err < best.err)) best = { ppm: span / d.metres, err };
      }
    }
    // Across the chain: a horizontal chain sits above/below the walls, a vertical one beside.
    const outside = d.axis === "x" ? d.y < by0 || d.y > by1 : d.x < bx0 || d.x > bx1;
    if (best) candidates.push({ ppm: best.ppm, outside });
  }
  const clusters: { ppm: number; n: number; outside: number }[] = [];
  for (const c of candidates) {
    const members = candidates.filter((o) => Math.abs(o.ppm / c.ppm - 1) < 0.1);
    if (members.length < 2) continue;
    clusters.push({
      ppm: members.reduce((s, m) => s + m.ppm, 0) / members.length,
      n: members.length,
      outside: members.filter((m) => m.outside).length,
    });
  }
  if (!clusters.length) return null;
  const hint = opts.hint ?? null;
  const agrees = (c: { ppm: number }) => hint !== null && Math.abs(c.ppm / hint - 1) < 0.3;
  const pick =
    [...clusters].filter((c) => c.outside >= 2).sort((a, b) => b.n - a.n)[0] ??
    [...clusters].filter(agrees).sort((a, b) => b.n - a.n)[0] ??
    (hint === null ? [...clusters].sort((a, b) => b.n - a.n)[0] : undefined);
  return pick ? { pixelsPerMeter: pick.ppm, matches: pick.n } : null;
}
