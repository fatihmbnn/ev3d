import DxfParser from "dxf-parser";
import {
  guessUnits,
  layerRole,
  unitsFromInsunits,
  type DArc,
  type DPoint,
  type DSegment,
  type DText,
  type Drawing,
  type LayerInfo,
  type LayerRole,
} from "./drawing";

/** The parts of dxf-parser's output this importer reads. */
interface DxfEntity {
  type: string;
  layer?: string;
  vertices?: { x: number; y: number }[];
  shape?: boolean;
  center?: { x: number; y: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  startPoint?: { x: number; y: number };
  position?: { x: number; y: number };
  text?: string;
  name?: string;
  xScale?: number;
  yScale?: number;
  rotation?: number;
}
interface DxfDoc {
  header?: Record<string, unknown>;
  entities?: DxfEntity[];
  blocks?: Record<string, { entities?: DxfEntity[]; position?: { x: number; y: number } }>;
}

export interface DxfFile {
  doc: DxfDoc;
  layers: LayerInfo[];
  /** Units per metre from $INSUNITS, or the guess from the drawing size. */
  units: { unitsPerMetre: number; guessed: boolean };
}

/** 2D affine transform [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f. */
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const apply = (m: M, p: { x: number; y: number }): DPoint => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** MTEXT formatting codes ({\fArial;…}, \P, \A1; …) → plain text. */
const plainText = (s: string) =>
  s
    .replace(/\\P/g, " ")
    .replace(/\\[A-Za-z][^;\\{}]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Calls `visit` for every entity, with block references expanded (nested up to 4 levels). */
function walk(
  doc: DxfDoc,
  visit: (e: DxfEntity, m: M, layer: string) => void,
  entities = doc.entities ?? [],
  m: M = I,
  inherited = "0",
  depth = 0,
) {
  for (const e of entities) {
    // Entities of a block drawn on layer "0" take the layer of the INSERT.
    const layer = !e.layer || e.layer === "0" ? inherited : e.layer;
    if (e.type === "INSERT" && depth < 4) {
      const block = doc.blocks?.[e.name ?? ""];
      if (!block?.entities) continue;
      const r = ((e.rotation ?? 0) * Math.PI) / 180;
      const sx = e.xScale ?? 1;
      const sy = e.yScale ?? 1;
      const p = e.position ?? { x: 0, y: 0 };
      const base = block.position ?? { x: 0, y: 0 };
      const local: M = [
        Math.cos(r) * sx,
        Math.sin(r) * sx,
        -Math.sin(r) * sy,
        Math.cos(r) * sy,
        p.x,
        p.y,
      ];
      const toBase: M = [1, 0, 0, 1, -base.x, -base.y];
      walk(doc, visit, block.entities, mul(m, mul(local, toBase)), layer, depth + 1);
      continue;
    }
    visit(e, m, layer);
  }
}

/** Parses a DXF file (ASCII). Throws a Turkish message when it is not readable. */
export function readDxf(text: string): DxfFile {
  let doc: DxfDoc | null;
  try {
    doc = new DxfParser().parseSync(text) as DxfDoc | null;
  } catch (e) {
    throw new Error(`DXF okunamadı: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  if (!doc) throw new Error("DXF okunamadı.");
  const counts = new Map<string, number>();
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  walk(doc, (e, m, layer) => {
    counts.set(layer, (counts.get(layer) ?? 0) + 1);
    for (const v of e.vertices ?? []) {
      const p = apply(m, v);
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
  });
  const layers: LayerInfo[] = [...counts.entries()]
    .map(([name, count]) => ({ name, count, role: layerRole(name) }))
    .sort((a, b) => b.count - a.count);
  const declared = unitsFromInsunits(doc.header?.["$INSUNITS"] as number | undefined);
  const size = Math.max(x1 - x0, y1 - y0);
  const units = declared
    ? { unitsPerMetre: declared, guessed: false }
    : { unitsPerMetre: guessUnits(Number.isFinite(size) ? size : 10).unitsPerMetre, guessed: true };
  return { doc, layers, units };
}

/** Layer roles to use: recognised names, overridden by the user's choices; unknown → ignore. */
export function resolveRoles(
  layers: readonly LayerInfo[],
  overrides: Record<string, LayerRole> = {},
): Record<string, LayerRole> {
  const out: Record<string, LayerRole> = {};
  for (const l of layers) out[l.name] = overrides[l.name] ?? l.role ?? "ignore";
  return out;
}

/** DXF entities → drawing, by layer role. Wall layers give wall faces (outlines). */
export function dxfToDrawing(file: DxfFile, roles: Record<string, LayerRole>): Drawing {
  const segments: DSegment[] = [];
  const arcs: DArc[] = [];
  const texts: DText[] = [];
  walk(file.doc, (e, m, layer) => {
    const role = roles[layer] ?? "ignore";
    if (role === "ignore") return;
    const kind = role === "wall" ? "wall-edge" : "detail";
    const seg = (a: DPoint, b: DPoint) => segments.push({ a, b, kind, layer });
    switch (e.type) {
      case "LINE": {
        const [a, b] = e.vertices ?? [];
        if (a && b) seg(apply(m, a), apply(m, b));
        break;
      }
      case "LWPOLYLINE":
      case "POLYLINE": {
        const v = (e.vertices ?? []).map((p) => apply(m, p));
        for (let i = 0; i + 1 < v.length; i++) seg(v[i]!, v[i + 1]!);
        if (e.shape && v.length > 2) seg(v[v.length - 1]!, v[0]!);
        break;
      }
      case "ARC": {
        if (!e.center || e.radius == null) break;
        // Transform the arc by its end points and centre (keeps mirrored blocks right).
        const c = apply(m, e.center);
        const at = (t: number) =>
          apply(m, {
            x: e.center!.x + e.radius! * Math.cos(t),
            y: e.center!.y + e.radius! * Math.sin(t),
          });
        let sweep = (e.endAngle ?? 0) - (e.startAngle ?? 0);
        while (sweep <= 0) sweep += 2 * Math.PI;
        const p0 = at(e.startAngle ?? 0);
        const pm = at((e.startAngle ?? 0) + sweep / 2);
        const r = Math.hypot(p0.x - c.x, p0.y - c.y);
        const am = Math.atan2(pm.y - c.y, pm.x - c.x);
        arcs.push({ c, r, a0: am - sweep / 2, a1: am + sweep / 2, layer });
        break;
      }
      case "TEXT":
      case "MTEXT": {
        const p = e.startPoint ?? e.position;
        if (p && e.text) texts.push({ ...apply(m, p), text: plainText(e.text), layer });
        break;
      }
      default:
        break;
    }
  });
  return { segments, arcs, texts, yUp: true, unitsPerMetre: file.units.unitsPerMetre };
}
