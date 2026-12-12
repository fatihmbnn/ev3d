import {
  normalizePlan,
  type Opening,
  type Plan,
  type PlanSource,
  type Room,
  type Wall,
} from "@ev3d/plan-core";
import type { PxSegment } from "./graph";
import type { PxOpening } from "./openings";

/** A wall in image pixels with its importer confidence. */
export interface PxWall extends PxSegment {
  confidence: number;
}

export interface PxLabel {
  /** Room name as it should appear ("Salon"). */
  name: string;
  type: Room["type"];
  x: number;
  y: number;
}

export interface BuildPlanInput {
  walls: PxWall[];
  openings: PxOpening[];
  /** Pixels per metre of the image frame. */
  pixelsPerMeter: number;
  /** Outer wall thickness (px), for the exterior/interior split. */
  wallThickness: number;
  labels?: PxLabel[];
  fileName: string;
  /** Underlay image (data URL) whose pixel frame the coordinates use. */
  backgroundImage?: string;
  /** Deskew applied to the coordinates (radians); the underlay is rotated the same way. */
  deskew?: number;
  name?: string;
  /** Source format; anything but "image" has no underlay or pixel scale. */
  format?: PlanSource["format"];
  /** Max distance (m) at which wall ends are welded by normalize. */
  mergeDistance?: number;
}

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Pixel walls/openings/labels → normalized PlanJSON in metres (+ Turkish warnings). */
export function buildPlan(input: BuildPlanInput): { plan: Plan; warnings: string[] } {
  const ppm = input.pixelsPerMeter;
  const m = (v: number) => v / ppm;
  const T = input.wallThickness;
  const walls: Wall[] = input.walls.map((w, i) => {
    const exterior = w.thickness >= T * 0.7;
    const t = m(w.thickness);
    return {
      id: `w${i}`,
      a: { x: m(w.a.x), y: m(w.a.y) },
      b: { x: m(w.b.x), y: m(w.b.y) },
      kind: exterior ? "exterior" : "interior",
      thickness: exterior
        ? Math.min(0.4, Math.max(0.18, round(t, 0.05)))
        : Math.min(0.2, Math.max(0.08, round(t, 0.01))),
      height: 2.7,
      confidence: w.confidence,
    };
  });

  const openings: Opening[] = [];
  input.openings.forEach((o, i) => {
    // The wall on the same line that contains the opening centre.
    const cx = (o.s + o.e) / 2;
    const host = input.walls.findIndex((w) => {
      const horizontal = Math.abs(w.a.y - w.b.y) < 1e-6;
      if ((o.axis === "h") !== horizontal) return false;
      const c = horizontal ? w.a.y : w.a.x;
      if (Math.abs(c - o.c) > Math.max(w.thickness, T) * 0.75) return false;
      const s0 = horizontal ? Math.min(w.a.x, w.b.x) : Math.min(w.a.y, w.b.y);
      const s1 = horizontal ? Math.max(w.a.x, w.b.x) : Math.max(w.a.y, w.b.y);
      return cx > s0 && cx < s1;
    });
    if (host < 0) return;
    const w = input.walls[host]!;
    const horizontal = Math.abs(w.a.y - w.b.y) < 1e-6;
    const aAlong = horizontal ? w.a.x : w.a.y;
    const bAlong = horizontal ? w.b.x : w.b.y;
    const forward = bAlong >= aAlong;
    const offset = Math.abs(cx - aAlong);
    const width = m(o.e - o.s);
    const isWindow = o.type === "window";
    const isDoor = o.type === "door";
    // Hinge towards wall.a = "left" (editor/3D convention).
    const hingeTowardsA = o.hingeAtStart === forward;
    // frontSide is relative to the +along direction; flip when the wall runs backwards.
    const front = forward ? o.frontSide : !o.frontSide;
    openings.push({
      id: `o${i}`,
      wallId: walls[host]!.id,
      type: isWindow ? "window" : isDoor ? (width > 1.3 ? "passage" : "door") : "passage",
      offset: m(offset),
      width: Math.min(4, Math.max(0.4, round(width, 0.05))),
      height: isWindow ? 1.3 : 2.1,
      sill: isWindow ? 0.9 : 0,
      swing: isDoor && width <= 1.3 ? (hingeTowardsA ? "left" : "right") : "none",
      swingSide: front ? "front" : "back",
      confidence: Math.min(1, Math.max(0.3, o.score)),
    });
  });

  const rooms: Room[] = (input.labels ?? []).map((l, i) => ({
    id: `label_${i}`,
    name: l.name,
    type: l.type,
    // A tiny triangle at the label: normalize keeps names of detected rooms that contain it.
    polygon: [
      { x: m(l.x), y: m(l.y) },
      { x: m(l.x) + 0.01, y: m(l.y) },
      { x: m(l.x), y: m(l.y) + 0.01 },
    ],
    floorMaterial: floorFor(l.type),
    wallMaterial: "paint_white",
  }));

  const plan: Plan = {
    version: 1,
    id: `import_${Date.now().toString(36)}`,
    name: input.name ?? input.fileName.replace(/\.[^.]+$/, ""),
    source:
      (input.format ?? "image") === "image"
        ? {
            format: "image",
            fileName: input.fileName,
            backgroundImage: input.backgroundImage,
            pixelsPerMeter: ppm,
            imageTransform: { x: 0, y: 0, rotation: ((input.deskew ?? 0) * 180) / Math.PI },
          }
        : { format: input.format!, fileName: input.fileName },
    floors: [
      { id: "f0", name: "Zemin kat", elevation: 0, walls, openings, rooms: [], furniture: [] },
    ],
    settings: { defaultWallHeight: 2.7, northAngle: 0, timeOfDay: 14 },
  };
  const result = normalizePlan(plan, { mergeDistance: input.mergeDistance ?? 0.08 });
  // Name the detected rooms from the OCR labels (point in polygon), keep "Oda N" otherwise.
  const floor = result.plan.floors[0]!;
  const named = floor.rooms.map((r) => {
    const label = rooms.find((l) => pointIn(l.polygon[0]!, r.polygon));
    return label
      ? { ...r, name: label.name, type: label.type, floorMaterial: label.floorMaterial }
      : r;
  });
  return {
    plan: { ...result.plan, floors: [{ ...floor, rooms: dedupeNames(named) }] },
    warnings: result.warnings,
  };
}

export function pointIn(p: { x: number; y: number }, poly: readonly { x: number; y: number }[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Two rooms labelled "Yatak Odası" become "Yatak Odası 1" and "Yatak Odası 2". */
export function dedupeNames(rooms: Room[]): Room[] {
  const count = new Map<string, number>();
  for (const r of rooms) count.set(r.name, (count.get(r.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return rooms.map((r) => {
    if ((count.get(r.name) ?? 0) < 2 || /\d$/.test(r.name)) return r;
    const n = (seen.get(r.name) ?? 0) + 1;
    seen.set(r.name, n);
    return { ...r, name: `${r.name} ${n}` };
  });
}

export function floorFor(type: Room["type"]): string {
  if (type === "kitchen" || type === "bathroom" || type === "wc") return "tile_white";
  if (type === "hall") return "marble";
  if (type === "balcony") return "tile_grey";
  return "parquet_oak";
}

/** Pixels per metre from door gaps (doors are ~0.9 m wide); null without doors. */
export function scaleFromDoors(openings: readonly PxOpening[]): number | null {
  const doors = openings.filter((o) => o.type === "door").map((o) => o.e - o.s);
  if (doors.length < 1) return null;
  doors.sort((a, b) => a - b);
  return doors[Math.floor(doors.length / 2)]! / 0.9;
}
