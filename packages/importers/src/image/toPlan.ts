import {
  insetRoomPolygon,
  labelPoint,
  normalizePlan,
  polygonArea,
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
  /** Balcony parapet: a low railing instead of a wall. */
  railing?: boolean;
}

export interface PxLabel {
  /** Room name as it should appear ("Salon"). */
  name: string;
  type: Room["type"];
  x: number;
  y: number;
  /** Net floor area written on the plan (m²). */
  area?: number;
  floorMaterial?: string;
  wallMaterial?: string;
}

/** Opening size tag ("90/210") at its position (px); width and height in metres. */
export interface PxOpeningTag {
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface BuildPlanInput {
  walls: PxWall[];
  openings: PxOpening[];
  /** Outlines (px) of the balconies whose railings are among the walls. */
  balconies?: readonly (readonly { x: number; y: number }[])[];
  /** Pixels per metre of the image frame. */
  pixelsPerMeter: number;
  /** Outer wall thickness (px), for the exterior/interior split. */
  wallThickness: number;
  labels?: PxLabel[];
  /** Size tags beside openings; they set the opening's width, height and kind. */
  tags?: PxOpeningTag[];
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

/** Body of a balcony parapet (m). */
/** Narrowest open passage, metres. */
const MIN_PASSAGE = 0.6;

export const RAILING = { thickness: 0.06, height: 1.05 } as const;

const round = (v: number, step: number) => Math.round(v / step) * step;

/** Pixel walls/openings/labels → normalized PlanJSON in metres (+ Turkish warnings). */
export function buildPlan(input: BuildPlanInput): { plan: Plan; warnings: string[] } {
  const ppm = input.pixelsPerMeter;
  const m = (v: number) => v / ppm;
  const T = input.wallThickness;
  const walls: Wall[] = input.walls.map((w, i) => {
    const exterior = w.thickness >= T * 0.7;
    const t = m(w.thickness);
    if (w.railing) {
      return {
        id: `w${i}`,
        a: { x: m(w.a.x), y: m(w.a.y) },
        b: { x: m(w.b.x), y: m(w.b.y) },
        kind: "railing",
        thickness: RAILING.thickness,
        height: RAILING.height,
        confidence: w.confidence,
      };
    }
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
    // Nobody walks through a slot: a narrow gap without a leaf is a column or a drawing gap.
    if (!isWindow && !isDoor && width < MIN_PASSAGE) return;
    // A wide gap with a door arc is an open passage unless it is glazed (balcony door).
    const wide = width > 1.3 && !o.glazed;
    // Hinge towards wall.a = "left" (editor/3D convention).
    const hingeTowardsA = o.hingeAtStart === forward;
    // frontSide is relative to the +along direction; flip when the wall runs backwards.
    const front = forward ? o.frontSide : !o.frontSide;
    openings.push({
      id: `o${i}`,
      wallId: walls[host]!.id,
      type: isWindow ? "window" : isDoor ? (wide ? "passage" : "door") : "passage",
      offset: m(offset),
      width: Math.min(4, Math.max(0.4, round(width, 0.05))),
      height: isWindow ? 1.3 : 2.1,
      sill: isWindow ? 0.9 : 0,
      swing: isDoor && !wide ? (hingeTowardsA ? "left" : "right") : "none",
      swingSide: front ? "front" : "back",
      confidence: Math.min(1, Math.max(0.3, o.score)),
    });
  });

  const labels = input.labels ?? [];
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
  // Ends closer than half a wall thickness are one junction (drawing noise at the image scale).
  const result = normalizePlan(plan, {
    mergeDistance: input.mergeDistance ?? Math.max(0.08, m(T) * 0.5),
  });
  // Name the detected rooms from the labels (point in polygon), keep "Oda N" otherwise. A room
  // with several labels ("Ebeveyn Yatak Odası" + "Soyunma Alanı") takes the one with an area.
  const floor = result.plan.floors[0]!;
  const named = floor.rooms.map((r) => {
    const net = Math.abs(polygonArea(insetRoomPolygon(r.polygon, floor.walls)));
    const label = labelForRoom(r.polygon, labels, ppm, net);
    if (!label) return r;
    // Finish lines are small print: tiled walls in a living room or bedroom and a wooden floor
    // in a bathroom are misreadings or another room's lines.
    const dry = label.type === "living" || label.type === "bedroom" || label.type === "balcony";
    const wall = label.wallMaterial?.startsWith("tile") && dry ? undefined : label.wallMaterial;
    const bath = label.type === "bathroom" || label.type === "wc";
    const floorMaterial =
      label.floorMaterial?.startsWith("parquet") && bath ? undefined : label.floorMaterial;
    return {
      ...r,
      name: label.name,
      type: label.type,
      floorMaterial: floorMaterial ?? floorFor(label.type),
      wallMaterial: wall ?? (bath ? "tile_white" : r.wallMaterial),
    };
  });
  const areas = (input.balconies ?? []).map((b) => b.map((p) => ({ x: m(p.x), y: m(p.y) })));
  const outdoor = named.map((r) => {
    const c = labelPoint(r.polygon);
    if (r.type === "balcony" || !areas.some((a) => pointIn(c, a))) return r;
    return { ...r, name: "Balkon", type: "balcony" as const, floorMaterial: floorFor("balcony") };
  });
  const tagged = balconyDoors(applyOpeningTags(floor, input.tags ?? [], ppm), floor.walls, outdoor);
  return {
    plan: {
      ...result.plan,
      floors: [
        {
          ...floor,
          openings: tagged,
          rooms: dedupeNames(nameShafts(outdoor, floor.walls, tagged)),
        },
      ],
    },
    warnings: result.warnings,
  };
}

/**
 * Ways out to a balcony. A wide opening without a leaf is a sliding door (plans draw its panes
 * like a window or leave the gap open); a leaf onto a balcony is a glazed balcony door.
 */
export function balconyDoors(
  openings: readonly Opening[],
  walls: readonly Wall[],
  rooms: readonly Room[],
): Opening[] {
  const balconies = rooms.filter((r) => r.type === "balcony");
  if (!balconies.length) return [...openings];
  const side = openings.map((o) => {
    const w = walls.find((x) => x.id === o.wallId);
    if (!w || w.kind === "railing") return null;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
    const off = w.thickness / 2 + 0.2;
    const sides = [1, -1].map((k) => ({ x: c.x - d.y * off * k, y: c.y + d.x * off * k }));
    return balconies.find((b) => sides.some((p) => pointIn(p, b.polygon)))?.id ?? null;
  });
  const hasLeaf = (id: string) => openings.some((o, i) => side[i] === id && o.type === "door");
  return openings.map((o, i) => {
    const id = side[i];
    if (!id) return o;
    if (o.type === "door") return { ...o, type: "balcony_door" };
    const wide = o.width >= 1.4;
    if (wide && (o.type === "passage" || (o.type === "window" && !hasLeaf(id))))
      return { ...o, type: "sliding_door", sill: 0, height: 2.2, swing: "none" };
    return o;
  });
}

/** The label of a room polygon (metres): those inside it, the one with an area first. */
/** Unnamed spaces under 1 m² that no door or window opens to are service shafts ("Şaft"). */
export function nameShafts(
  rooms: readonly Room[],
  walls: readonly Wall[],
  openings: readonly Opening[],
): Room[] {
  const centres = openings.flatMap((o) => {
    const w = walls.find((x) => x.id === o.wallId);
    if (!w) return [];
    const t = o.offset / (Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1);
    return [{ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t }];
  });
  return rooms.map((r) => {
    if (!/^Oda \d+$/.test(r.name) || Math.abs(polygonArea(r.polygon)) >= 1) return r;
    const open = centres.some((c) =>
      r.polygon.some((a, i) => {
        const b = r.polygon[(i + 1) % r.polygon.length]!;
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const t = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (L * L);
        const d = Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / L;
        return t > 0 && t < 1 && d < 0.05;
      }),
    );
    return open ? r : { ...r, name: "Şaft", type: "other" };
  });
}

/**
 * A label fits a room when its written area is within a factor of two of the room's and a
 * living room, bedroom or kitchen is not a cupboard-sized space (a misplaced or misread label).
 */
export function plausibleLabel(label: PxLabel, roomArea: number): boolean {
  if (label.area !== undefined && (roomArea < label.area / 2 || roomArea > label.area * 2))
    return false;
  if (
    (label.type === "living" || label.type === "bedroom" || label.type === "kitchen") &&
    roomArea < 3
  )
    return false;
  return true;
}

export function labelForRoom(
  polygon: readonly { x: number; y: number }[],
  labels: readonly PxLabel[],
  ppm: number,
  /** Net floor area of the room (m²): what plans write under the name. */
  area = Math.abs(polygonArea(polygon)),
): PxLabel | null {
  const inside = labels.filter(
    (l) => pointIn({ x: l.x / ppm, y: l.y / ppm }, polygon) && plausibleLabel(l, area),
  );
  const best = inside.find((l) => l.area !== undefined) ?? inside[0] ?? null;
  if (!best) return null;
  // "Banyo" read off the second line of "Ebvy / Banyo": the fuller name of the same kind wins.
  const stem = best.name.toLocaleLowerCase("tr").slice(0, 4);
  const fuller = inside.find(
    (l) =>
      l.type === best.type &&
      l.name.length > best.name.length &&
      l.name.toLocaleLowerCase("tr").includes(` ${stem}`),
  );
  return fuller ? { ...best, name: fuller.name } : best;
}

/**
 * Size tags → openings: each tag goes to the nearest opening centre within 1.2 m (one tag per
 * opening, closest pairs first). The tag's width and height replace the measured ones; a tag
 * lower than 2 m is a window (sill so that its top is at 2.4 m), a door-height tag on an
 * opening without a leaf is a full-height window (French window).
 */
export function applyOpeningTags(
  floor: Plan["floors"][number],
  tags: readonly PxOpeningTag[],
  ppm: number,
): Opening[] {
  if (!tags.length) return floor.openings;
  const centre = (o: Opening) => {
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) return null;
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    return {
      x: w.a.x + ((w.b.x - w.a.x) * o.offset) / len,
      y: w.a.y + ((w.b.y - w.a.y) * o.offset) / len,
    };
  };
  const pairs: { o: number; t: number; d: number }[] = [];
  floor.openings.forEach((o, oi) => {
    const c = centre(o);
    if (!c) return;
    tags.forEach((t, ti) => {
      const d = Math.hypot(t.x / ppm - c.x, t.y / ppm - c.y);
      if (d <= 1.2) pairs.push({ o: oi, t: ti, d });
    });
  });
  pairs.sort((a, b) => a.d - b.d);
  const usedO = new Set<number>();
  const usedT = new Set<number>();
  // The drawing decides when a tag contradicts it (a misread digit, "160/150" for "100/220"):
  // widths must roughly agree and a door with a drawn leaf is no window.
  const fits = (o: Opening, t: PxOpeningTag) => {
    // A plain gap carries no evidence of its own, so its tag is given more room.
    const tol = o.type === "passage" ? 1.6 : 1.35;
    const ratio = t.width / o.width;
    if (ratio > tol || ratio < 1 / tol) return false;
    return !(t.height < 2 && o.type === "door" && (o.confidence ?? 0) >= 0.8);
  };
  const out = floor.openings.map((o) => ({ ...o }));
  for (const p of pairs) {
    if (usedO.has(p.o) || usedT.has(p.t)) continue;
    if (!fits(out[p.o]!, tags[p.t]!)) continue;
    usedO.add(p.o);
    usedT.add(p.t);
    const o = out[p.o]!;
    const t = tags[p.t]!;
    o.width = t.width;
    o.height = t.height;
    o.confidence = Math.max(o.confidence ?? 0.5, 0.9);
    if (t.height < 2) {
      o.type = "window";
      o.sill = Math.max(0, Math.round((2.4 - t.height) * 100) / 100);
      o.swing = "none";
    } else if (o.type === "door" || o.type === "passage") {
      o.sill = 0;
      // Plain passages carry no size tag: a tagged one is a door whose leaf was not recognised.
      o.type = "door";
    } else {
      // Door-height glazing without a leaf.
      o.sill = 0;
    }
  }
  // A tag beside a wall with no opening near it: the opening was drawn too thin to be found
  // (a door between a wall end and a jamb drawn as hairlines). It is placed where the tag is.
  tags.forEach((t, ti) => {
    // A tag that contradicts the opening beside it was misread: it does not mean another one.
    if (usedT.has(ti) || pairs.some((x) => x.t === ti)) return;
    const p = { x: t.x / ppm, y: t.y / ppm };
    let best: { wall: Wall; along: number; d: number } | null = null;
    for (const w of floor.walls) {
      const dx = w.b.x - w.a.x;
      const dy = w.b.y - w.a.y;
      const len = Math.hypot(dx, dy);
      if (len < t.width) continue;
      const along = ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / len;
      if (along < t.width / 2 || along > len - t.width / 2) continue;
      const d = Math.abs((p.x - w.a.x) * dy - (p.y - w.a.y) * dx) / len;
      if (d <= w.thickness / 2 + 0.45 && (!best || d < best.d)) best = { wall: w, along, d };
    }
    if (!best) return;
    const { wall, along } = best;
    const clash = out.some(
      (o) => o.wallId === wall.id && Math.abs(o.offset - along) < (o.width + t.width) / 2,
    );
    if (clash) return;
    const window = t.height < 2;
    out.push({
      id: `o_tag${ti}`,
      wallId: wall.id,
      type: window ? "window" : "door",
      offset: along,
      width: t.width,
      height: t.height,
      sill: window ? Math.max(0, Math.round((2.4 - t.height) * 100) / 100) : 0,
      swing: window ? "none" : "left",
      swingSide: "front",
      confidence: 0.6,
    });
  });
  return out;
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
  if (type === "balcony") return "deck";
  // One continuous parquet through the dry rooms and the hall.
  return "parquet_herringbone";
}

/** Finishes a room of a type gets unless the plan names them. */
export const roomDefaults = (type: Room["type"]) => ({
  floorMaterial: floorFor(type),
  wallMaterial: type === "bathroom" || type === "wc" ? "tile_white" : "paint_white",
});

/** Pixels per metre from door gaps (doors are ~0.9 m wide); null without doors. */
export function scaleFromDoors(openings: readonly PxOpening[]): number | null {
  const doors = openings.filter((o) => o.type === "door").map((o) => o.e - o.s);
  if (doors.length < 1) return null;
  doors.sort((a, b) => a - b);
  return doors[Math.floor(doors.length / 2)]! / 0.9;
}
