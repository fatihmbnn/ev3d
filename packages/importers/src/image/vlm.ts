import type { OcrText } from "./ocr/parse";
import type { RGBAImage } from "./raster";

/**
 * Local vision-language model channel (Ollama, e.g. qwen3-vl): reads every text on the plan
 * (room names, areas, finishes, opening size tags) with its position. Small CAD text is
 * unreadable for Tesseract; the VLM reads it from enlarged tiles.
 *
 * Pure parts only: tiling, prompt/schema and response parsing. The HTTP call is the caller's.
 */

export interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Overlapping square-ish tiles of at most `size` px covering the image (the model sees each
 * one at its native resolution, so text stays legible).
 */
export function planTiles(width: number, height: number, size = 900, overlap = 0.2): Tile[] {
  const tiles: Tile[] = [];
  const nx = Math.max(1, Math.ceil((width - size * overlap) / (size * (1 - overlap))));
  const ny = Math.max(1, Math.ceil((height - size * overlap) / (size * (1 - overlap))));
  const tw = Math.min(width, Math.ceil(width / nx + (nx > 1 ? size * overlap : 0)));
  const th = Math.min(height, Math.ceil(height / ny + (ny > 1 ? size * overlap : 0)));
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = nx === 1 ? 0 : Math.round(((width - tw) * i) / (nx - 1));
      const y = ny === 1 ? 0 : Math.round(((height - th) * j) / (ny - 1));
      tiles.push({ x, y, width: tw, height: th });
    }
  return tiles;
}

/** Crop of an RGBA image. */
export function cropRGBA(img: RGBAImage, t: Tile): RGBAImage {
  const data = new Uint8ClampedArray(t.width * t.height * 4);
  for (let y = 0; y < t.height; y++) {
    const src = ((t.y + y) * img.width + t.x) * 4;
    data.set(img.data.subarray(src, src + t.width * 4), y * t.width * 4);
  }
  return { width: t.width, height: t.height, data };
}

export const VLM_PROMPT =
  "This is part of an architectural floor plan (Turkish). List EVERY piece of text you can " +
  "read, including very small text: room names (SALON, YATAK OD., BANYO, WC, ANTRE, BALKON…), " +
  'areas ("29.09 m2"), finish lines ("Döş: Ahşap K.", "Duvar: Fayans", "Tavan: Badana"), ' +
  'door and window size tags ("90/210", "160/150", often rotated 90°) and dimensions. ' +
  "One entry per text line, copied exactly as written. For each, give its bounding box " +
  "[x1, y1, x2, y2] in coordinates normalised to 0–1000 over this image. Ignore table cells " +
  "that are not part of the plan if unsure, but include them if readable.";

export const VLM_SCHEMA = {
  type: "object",
  properties: {
    texts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          bbox: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
        },
        required: ["text", "bbox"],
      },
    },
  },
  required: ["texts"],
} as const;

/**
 * Model answer for one tile → texts in image pixels. Boxes are 0–1000 relative to the tile
 * (Qwen-VL convention); boxes in tile pixels (any coordinate > 1000 or `pixelBoxes`) are
 * accepted too. Rotated text (taller than wide) is marked vertical.
 */
export function parseVlmTexts(
  raw: string,
  tile: Tile,
  opts: { pixelBoxes?: boolean } = {},
): OcrText[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    // Some models wrap JSON in prose or code fences.
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return [];
    try {
      data = JSON.parse(m[0]);
    } catch {
      return [];
    }
  }
  const list = (data as { texts?: unknown }).texts;
  if (!Array.isArray(list)) return [];
  const out: OcrText[] = [];
  for (const e of list) {
    const text = typeof e?.text === "string" ? e.text.trim() : "";
    const b = e?.bbox;
    if (!text || !Array.isArray(b) || b.length !== 4 || !b.every((v) => Number.isFinite(v)))
      continue;
    let [x1, y1, x2, y2] = b as number[];
    if (x2! < x1!) [x1, x2] = [x2, x1];
    if (y2! < y1!) [y1, y2] = [y2, y1];
    const px = opts.pixelBoxes || Math.max(x2!, y2!) > 1000;
    const sx = px ? 1 : tile.width / 1000;
    const sy = px ? 1 : tile.height / 1000;
    const r = {
      text,
      x0: tile.x + x1! * sx,
      y0: tile.y + y1! * sy,
      x1: tile.x + x2! * sx,
      y1: tile.y + y2! * sy,
      confidence: 90,
      line: true,
    };
    if (r.x1 - r.x0 < 1 || r.y1 - r.y0 < 1) continue;
    out.push(r.y1 - r.y0 > (r.x1 - r.x0) * 1.5 && text.length > 2 ? { ...r, vertical: true } : r);
  }
  return out;
}

/**
 * Texts from overlapping tiles → one list: the same text read in two tiles (boxes overlapping
 * by more than half the smaller one) is kept once.
 */
export function mergeTileTexts(lists: readonly OcrText[][]): OcrText[] {
  const out: OcrText[] = [];
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  for (const list of lists)
    for (const t of list) {
      const dup = out.find((o) => {
        if (norm(o.text) !== norm(t.text)) return false;
        const ix = Math.min(o.x1, t.x1) - Math.max(o.x0, t.x0);
        const iy = Math.min(o.y1, t.y1) - Math.max(o.y0, t.y0);
        if (ix <= 0 || iy <= 0) return false;
        const small = Math.min((o.x1 - o.x0) * (o.y1 - o.y0), (t.x1 - t.x0) * (t.y1 - t.y0));
        return ix * iy > small * 0.4;
      });
      if (!dup) out.push(t);
    }
  return out;
}

/** Second pass: one unnamed room cut out of the plan, asked for its name only. */
export const ROOM_NAME_PROMPT =
  "This is one room cut out of an architectural floor plan. Read the room name label written " +
  'inside it exactly as printed (for example "W.c.", "Lv.", "BANYO", "KILER"). Room names are ' +
  'short words, often abbreviated; lines starting with "Döş", "Duvar" or "Tavan" are finishes, ' +
  "not names. If no room name is printed, answer an empty name. Answer JSON.";

export const ROOM_NAME_SCHEMA = {
  type: "object",
  properties: { name: { type: "string" } },
  required: ["name"],
} as const;

/** A room the first pass left unnamed ("Oda N"), with its crop in the analysis frame. */
export interface RoomCrop {
  roomId: string;
  /** Crop in pixels of the analysis image (before deskew). */
  tile: Tile;
  /** A point inside the room (analysis px, before deskew) where its name is placed. */
  at: { x: number; y: number };
}

type Pt = { x: number; y: number };

/**
 * Unnamed rooms of a plausible size (0.5–40 m²) → crops of the analysis image. Plan metres
 * are mapped back with the plan's scale and the analysis deskew.
 */
export function unnamedRoomCrops(
  rooms: readonly { id: string; name: string; polygon: readonly Pt[] }[],
  ppm: number,
  deskew: number,
  width: number,
  height: number,
): RoomCrop[] {
  const out: RoomCrop[] = [];
  const unrotate = (p: Pt): Pt => {
    const c = Math.cos(-deskew);
    const s = Math.sin(-deskew);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
  };
  for (const r of rooms) {
    if (!/^Oda \d+$/.test(r.name) || r.polygon.length < 3) continue;
    let area = 0;
    for (let i = 0; i < r.polygon.length; i++) {
      const a = r.polygon[i]!;
      const b = r.polygon[(i + 1) % r.polygon.length]!;
      area += a.x * b.y - b.x * a.y;
    }
    area = Math.abs(area / 2);
    if (area < 0.5 || area > 40) continue;
    const px = r.polygon.map((p) => unrotate({ x: p.x * ppm, y: p.y * ppm }));
    const x0 = Math.min(...px.map((p) => p.x));
    const x1 = Math.max(...px.map((p) => p.x));
    const y0 = Math.min(...px.map((p) => p.y));
    const y1 = Math.max(...px.map((p) => p.y));
    const tx = Math.max(0, Math.floor(x0));
    const ty = Math.max(0, Math.floor(y0));
    const tile = {
      x: tx,
      y: ty,
      width: Math.min(width, Math.ceil(x1)) - tx,
      height: Math.min(height, Math.ceil(y1)) - ty,
    };
    if (tile.width < 8 || tile.height < 8) continue;
    // Centroid of the polygon (rooms are close to convex).
    const cx = px.reduce((s, p) => s + p.x, 0) / px.length;
    const cy = px.reduce((s, p) => s + p.y, 0) / px.length;
    out.push({ roomId: r.id, tile, at: { x: cx, y: cy } });
  }
  return out;
}

/** The second pass's answer → a one-line text at the room's centre, or null. */
export function roomNameText(raw: string, crop: RoomCrop): OcrText | null {
  let name: string;
  try {
    const v = JSON.parse(raw) as { name?: unknown };
    name = typeof v.name === "string" ? v.name.trim() : "";
  } catch {
    return null;
  }
  if (!name) return null;
  const { x, y } = crop.at;
  return { text: name, x0: x - 20, x1: x + 20, y0: y - 5, y1: y + 5, confidence: 80, line: true };
}
