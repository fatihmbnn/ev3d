import type { Room } from "@ev3d/plan-core";
import { foldText, groupWords, roomFromText, type OcrText } from "./parse";

/**
 * Architectural label blocks as Turkish plans write them:
 *
 *   SALON            ← room name
 *   29.09 m2         ← net floor area
 *   Döş: Ahşap K.    ← floor finish
 *   Duvar: Saten Alçı← wall finish
 *   Tavan: Badana    ← ceiling finish
 *
 * and opening size tags "90/210" (width/height in cm) beside doors and windows.
 */

export interface RoomLabel {
  name: string;
  type: Room["type"];
  /** Centre of the name (image px). */
  x: number;
  y: number;
  /** Net floor area written under the name (m²). */
  area?: number;
  floorMaterial?: string;
  wallMaterial?: string;
}

export interface OpeningTag {
  /** Clear width and height (m). */
  width: number;
  height: number;
  x: number;
  y: number;
}

/** "29.09 m2", "10,54m²", "4.83 m 2", "7,00 m2" → m²; null otherwise. */
export function parseArea(text: string): number | null {
  const t = text.replace(/\s+/g, "").replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, "0");
  const m = t.match(/^(\d{1,3})(?:[.,](\d{1,2}))?m(?:2|²|\^2|[i?*t])?$/i);
  if (!m || !/m/i.test(t)) return null;
  // A bare "12m" is a length, not an area: require the square mark or decimals.
  if (!/m(2|²|\^2|[i?*t])$/i.test(t) && !m[2]) return null;
  const v = Number(`${m[1]}.${m[2] ?? "0"}`);
  return v >= 0.3 && v <= 1000 ? v : null;
}

/** "90/210", "160 / 150", "90/2 10", "1.00/2.00" (m) → { width, height } in m; null otherwise. */
export function parseOpeningTag(text: string): { width: number; height: number } | null {
  const t = text.replace(/\s+/g, "").replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
  const metres = t.match(/^(\d[.,]\d{1,2})[/\\](\d[.,]\d{1,2})$/);
  const m = metres ?? t.match(/^(\d{2,3})[/\\](\d{2,3})$/);
  if (!m) return null;
  const k = metres ? 100 : 1;
  const w = Math.round(Number(m[1]!.replace(",", ".")) * k);
  const h = Math.round(Number(m[2]!.replace(",", ".")) * k);
  if (w < 40 || w > 400 || h < 40 || h > 300) return null;
  return { width: w / 100, height: h / 100 };
}

/**
 * Finish lines → material ids of the 3D viewer. "Döş" (döşeme) is the floor, "Duvar" the walls;
 * the ceiling is always painted.
 */
export function parseFinish(text: string): { floor?: string; wall?: string } | null {
  const f = foldText(text).replace(/\s+/g, "");
  const floor = f.match(/^(dos|dosm|doseme|zemin|yer)(.*)$/);
  if (floor) {
    const v = floor[2]!;
    if (/ahsap|parke|lamin|laminat|ahs/.test(v)) return { floor: "parquet_oak" };
    if (/mermer/.test(v)) return { floor: "marble" };
    if (/hali|carpet/.test(v)) return { floor: "carpet" };
    if (/granit|beton|sap/.test(v)) return { floor: "tile_grey" };
    if (/ser|seramik|kpl|kapl|fayans|porselen|karo/.test(v)) return { floor: "tile_white" };
    return {};
  }
  const wall = f.match(/^(duvar|dvr)(.*)$/);
  if (wall) {
    const v = wall[2]!;
    if (/fayans|seramik|ser/.test(v)) return { wall: "tile_white" };
    return { wall: "paint_white" };
  }
  if (/^tavan/.test(f)) return {};
  return null;
}

/**
 * Room label blocks: each room name with the area and finish lines right under it (within a
 * few line heights, overlapping horizontally). Names without an area are kept (rooms without
 * an area label, notes like "Soyunma Alanı" inside a room).
 */
export function roomBlocks(texts: readonly OcrText[], minConfidence = 40): RoomLabel[] {
  // Unsure words go first: one misread piece ("YATAK fa]") must not spoil the whole phrase.
  const phrases = groupWords(texts.filter((t) => t.confidence >= minConfidence)).filter(
    (t) => !t.vertical,
  );
  const used = new Set<OcrText>();
  const out: RoomLabel[] = [];
  for (const t of phrases) {
    if (used.has(t)) continue;
    const h = Math.max(4, t.y1 - t.y0);
    let r = roomFromText(t.text);
    if (!r) {
      // Names written on two lines ("SOYUNMA" / "ALANI", "Ebvy" / "Banyo").
      const next = phrases.find(
        (o) =>
          o !== t &&
          o.y0 >= t.y1 - h * 0.5 &&
          o.y0 < t.y1 + h * 0.8 &&
          o.x1 > t.x0 - h &&
          o.x0 < t.x1 + h,
      );
      r = next ? roomFromText(`${t.text}${next.text}`) : null;
      if (!r) continue;
      used.add(next!);
    }
    const label: RoomLabel = { ...r, x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 };
    const below = phrases
      .filter(
        (o) =>
          o !== t &&
          !used.has(o) &&
          (o.y0 + o.y1) / 2 > t.y1 - h * 0.3 &&
          o.y0 < t.y1 + h * 4.5 &&
          o.x1 > t.x0 - h * 2 &&
          o.x0 < t.x1 + h * 2,
      )
      .sort((a, b) => a.y0 - b.y0);
    for (const o of below) {
      if (roomFromText(o.text)) break;
      const area = parseArea(o.text);
      if (area !== null && label.area === undefined) {
        label.area = area;
        used.add(o);
        continue;
      }
      const fin = parseFinish(o.text);
      if (fin) {
        if (fin.floor) label.floorMaterial = fin.floor;
        if (fin.wall) label.wallMaterial = fin.wall;
        used.add(o);
      }
    }
    out.push(label);
  }
  return out;
}

/** Opening size tags with their centre (image px). */
export function openingTags(texts: readonly OcrText[], minConfidence = 40): OpeningTag[] {
  const out: OpeningTag[] = [];
  for (const t of groupWords(texts)) {
    if (t.confidence < minConfidence) continue;
    const tag = parseOpeningTag(t.text);
    if (tag) out.push({ ...tag, x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 });
  }
  return out;
}

/**
 * Pixels per metre from room areas: each labelled room's measured area `areaPx` (px²) against
 * its label gives a scale; the median of the scales that agree (±8 %) with most others wins.
 */
export function scaleFromAreas(rooms: readonly { areaPx: number; area: number }[]): {
  pixelsPerMeter: number;
  matches: number;
  /** Relative spread of the agreeing scales (max/min − 1). */
  spread: number;
} | null {
  const s = rooms
    .filter((r) => r.areaPx > 0 && r.area > 0)
    .map((r) => Math.sqrt(r.areaPx / r.area))
    .sort((a, b) => a - b);
  if (!s.length) return null;
  let best: number[] = [];
  for (const c of s) {
    const members = s.filter((v) => Math.abs(v / c - 1) <= 0.08);
    const spread = (m: number[]) => m[m.length - 1]! / m[0]! - 1;
    if (
      members.length > best.length ||
      (members.length === best.length && spread(members) < spread(best))
    )
      best = members;
  }
  if (best.length < Math.min(2, s.length)) return null;
  return {
    pixelsPerMeter: best[Math.floor(best.length / 2)]!,
    matches: best.length,
    spread: best[best.length - 1]! / best[0]! - 1,
  };
}
