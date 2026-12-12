/** A 2D vector drawing read from DXF, SVG or PDF, in drawing units. */

export interface DPoint {
  x: number;
  y: number;
}

/**
 * How a segment is meant:
 * - "wall-edge": one face of a wall (DXF wall layer outline, edge of a filled wall shape)
 * - "wall-stroke": a wall drawn as one thick stroke along its centre line (width = thickness)
 * - "detail": thin linework (door leaves, window glazing, furniture, frames…)
 */
export type SegmentKind = "wall-edge" | "wall-stroke" | "detail";

export interface DSegment {
  a: DPoint;
  b: DPoint;
  kind: SegmentKind;
  /** Stroke width in drawing units (wall-stroke). */
  width?: number;
  /** Source layer or group ("" when the format has none). */
  layer: string;
}

/** Circular arc; angles in radians in drawing coordinates, sweeping from a0 to a1. */
export interface DArc {
  c: DPoint;
  r: number;
  a0: number;
  a1: number;
  layer: string;
}

export interface DText {
  x: number;
  y: number;
  text: string;
  layer: string;
}

export interface Drawing {
  segments: DSegment[];
  arcs: DArc[];
  texts: DText[];
  /** CAD drawings have Y up; SVG/PDF page coordinates have Y down. */
  yUp: boolean;
  /** Drawing units per metre when the file says so (DXF $INSUNITS), else null. */
  unitsPerMetre: number | null;
}

export type LayerRole = "wall" | "door" | "window" | "text" | "ignore";

export interface LayerInfo {
  name: string;
  /** Number of drawing entities on the layer. */
  count: number;
  /** Role recognised from the layer name, null when unknown. */
  role: LayerRole | null;
}

const fold = (s: string) =>
  s.toLocaleUpperCase("tr-TR").replace(/İ/g, "I").normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Layer name patterns (doc §4.3), Turkish and English, AIA (A-WALL) style included. */
const LAYER_PATTERNS: [RegExp, LayerRole][] = [
  [/(^|[^A-Z])(DUVAR|WALL|WALLS|MUR|A-WALL)([^A-Z]|$)|^A-WALL/, "wall"],
  [/(^|[^A-Z])(KAPI|KAPILAR|DOOR|DOORS)([^A-Z]|$)|^A-DOOR/, "door"],
  [/(^|[^A-Z])(PENCERE|PENCERELER|WINDOW|WINDOWS|GLAZ|GLAZING)([^A-Z]|$)|^A-GLAZ/, "window"],
  [
    /(^|[^A-Z])(TEXT|TEXTS|YAZI|YAZILAR|ANNO|ANNOTATION|ODA|ODALAR|ROOM|ROOMS|MAHAL|AREA)([^A-Z]|$)|^A-ANNO|^A-AREA/,
    "text",
  ],
  [
    /(^|[^A-Z])(DIM|DIMS|DIMENSION|OLCU|OLCULER|MOBILYA|ESYA|FURN|FURNITURE|HATCH|TARAMA|DEFPOINTS|GRID|AKS|CERCEVE|FRAME|TITLE|PAFTA)([^A-Z]|$)|^A-FURN|^A-DIMS/,
    "ignore",
  ],
];

export function layerRole(name: string): LayerRole | null {
  const n = fold(name.trim());
  for (const [re, role] of LAYER_PATTERNS) if (re.test(n)) return role;
  return null;
}

/** $INSUNITS → drawing units per metre (null when unitless or unknown). */
export function unitsFromInsunits(code: number | undefined): number | null {
  switch (code) {
    case 1:
      return 1 / 0.0254; // inch
    case 2:
      return 1 / 0.3048; // foot
    case 4:
      return 1000;
    case 5:
      return 100;
    case 6:
      return 1;
    case 14:
      return 10; // decimetre
    default:
      return null;
  }
}

/**
 * Guesses drawing units from the size of the walls: a dwelling is a few to some tens of
 * metres across. Picks m, cm or mm so that the largest side falls closest to ~12 m.
 */
export function guessUnits(extent: number): { unitsPerMetre: number; label: "m" | "cm" | "mm" } {
  const options = [
    { unitsPerMetre: 1, label: "m" as const },
    { unitsPerMetre: 100, label: "cm" as const },
    { unitsPerMetre: 1000, label: "mm" as const },
  ];
  let best = options[0]!;
  let bestScore = Infinity;
  for (const o of options) {
    const metres = extent / o.unitsPerMetre;
    const score = Math.abs(Math.log(metres / 12));
    if (score < bestScore) {
      best = o;
      bestScore = score;
    }
  }
  return best;
}

export const unitLabel = (unitsPerMetre: number): string =>
  unitsPerMetre === 1000 ? "mm" : unitsPerMetre === 100 ? "cm" : unitsPerMetre === 1 ? "m" : "?";
