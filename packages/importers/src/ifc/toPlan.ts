import {
  normalizePlan,
  type Floor,
  type Opening,
  type Plan,
  type Room,
  type Wall,
} from "@ev3d/plan-core";
import { roomFromText } from "../image/ocr/parse";
import { dedupeNames, floorFor, pointIn } from "../image/toPlan";

type P = { x: number; y: number };

/** One building element reduced to what the plan needs, in metres (plan x, y = world x, z). */
export interface IfcElement {
  kind: "wall" | "door" | "window" | "opening" | "space";
  id: number;
  name: string;
  /** Footprint points (world x, z), any order. */
  pts: P[];
  minY: number;
  maxY: number;
  /** Doors: hinge side from IfcDoor OperationType when the file gives one. */
  swing?: "left" | "right";
}

export interface IfcStorey {
  name: string;
  /** Metres. */
  elevation: number;
}

export interface IfcPlanResult {
  plan: Plan;
  warnings: string[];
  report: { walls: number; openings: number; spaces: number; floors: number; skipped: number };
}

const sub = (a: P, b: P) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;
const cross = (a: P, b: P) => a.x * b.y - a.y * b.x;
const len = (a: P) => Math.hypot(a.x, a.y);

/** Convex hull (monotone chain), counter-clockwise. */
export function convexHull(points: readonly P[]): P[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const lower: P[] = [];
  for (const p of pts) {
    while (
      lower.length >= 2 &&
      cross(
        sub(lower[lower.length - 1]!, lower[lower.length - 2]!),
        sub(p, lower[lower.length - 1]!),
      ) <= 1e-12
    )
      lower.pop();
    lower.push(p);
  }
  const upper: P[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (
      upper.length >= 2 &&
      cross(
        sub(upper[upper.length - 1]!, upper[upper.length - 2]!),
        sub(p, upper[upper.length - 1]!),
      ) <= 1e-12
    )
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export interface OrientedRect {
  center: P;
  /** Unit vector along the long side. */
  u: P;
  length: number;
  width: number;
}

/** Minimum-area enclosing rectangle (rotating calipers over the hull edges). */
export function minAreaRect(points: readonly P[]): OrientedRect | null {
  const hull = convexHull(points);
  if (hull.length < 2) return null;
  let best: (OrientedRect & { area: number }) | null = null;
  for (let i = 0; i < hull.length; i++) {
    const e = sub(hull[(i + 1) % hull.length]!, hull[i]!);
    const L = len(e);
    if (L < 1e-9) continue;
    const u = { x: e.x / L, y: e.y / L };
    const n = { x: -u.y, y: u.x };
    let u0 = Infinity;
    let u1 = -Infinity;
    let n0 = Infinity;
    let n1 = -Infinity;
    for (const p of hull) {
      const a = dot(p, u);
      const b = dot(p, n);
      u0 = Math.min(u0, a);
      u1 = Math.max(u1, a);
      n0 = Math.min(n0, b);
      n1 = Math.max(n1, b);
    }
    const area = (u1 - u0) * (n1 - n0);
    if (!best || area < best.area - 1e-12) {
      const cu = (u0 + u1) / 2;
      const cn = (n0 + n1) / 2;
      const long = u1 - u0 >= n1 - n0;
      best = {
        area,
        center: { x: u.x * cu + n.x * cn, y: u.y * cu + n.y * cn },
        u: long ? u : n,
        length: Math.max(u1 - u0, n1 - n0),
        width: Math.min(u1 - u0, n1 - n0),
      };
    }
  }
  if (!best) return null;
  // Canonical direction: +x first, then +y, so results do not depend on hull order.
  if (best.u.x < -1e-9 || (Math.abs(best.u.x) <= 1e-9 && best.u.y < 0))
    best.u = { x: -best.u.x, y: -best.u.y };
  return { center: best.center, u: best.u, length: best.length, width: best.width };
}

function distToSeg(p: P, a: P, b: P) {
  const d = sub(b, a);
  const L2 = dot(d, d) || 1;
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / L2));
  return len(sub(p, { x: a.x + d.x * t, y: a.y + d.y * t }));
}

function lineIntersection(a: P, u: P, b: P, v: P): P | null {
  const den = cross(u, v);
  if (Math.abs(den) < 1e-6) return null;
  const t = cross(sub(b, a), v) / den;
  return { x: a.x + u.x * t, y: a.y + u.y * t };
}

interface WallLine {
  a: P;
  b: P;
  t: number;
  h: number;
  base: number;
  name: string;
}

/**
 * Wall ends that stop inside another wall (IFC walls usually overlap at corners and
 * T-junctions) are moved onto that wall's centre line, so the plan graph closes.
 */
export function joinWallEnds(walls: WallLine[], tolerance = 0.05) {
  for (const w of walls) {
    const u = sub(w.b, w.a);
    const L = len(u);
    const uu = { x: u.x / L, y: u.y / L };
    for (const end of ["a", "b"] as const) {
      const p = w[end];
      let best: { q: P; d: number } | null = null;
      for (const o of walls) {
        if (o === w) continue;
        const ov = sub(o.b, o.a);
        const oL = len(ov);
        const ou = { x: ov.x / oL, y: ov.y / oL };
        if (Math.abs(cross(uu, ou)) < 0.2) continue; // (nearly) parallel
        const d = distToSeg(p, o.a, o.b);
        if (d > o.t / 2 + tolerance + w.t / 2) continue;
        const q = lineIntersection(w.a, uu, o.a, ou);
        if (!q) continue;
        // Only small moves: the end must already be at the other wall.
        const move = len(sub(q, p));
        if (move > o.t / 2 + w.t / 2 + tolerance) continue;
        if (distToSeg(q, o.a, o.b) > 1e-3 + tolerance) continue;
        if (!best || move < best.d) best = { q, d: move };
      }
      if (best) w[end] = best.q;
    }
  }
}

/** Groups elements into floors by their base height. */
function floorIndex(base: number, levels: readonly number[]) {
  let idx = 0;
  for (let i = 0; i < levels.length; i++) if (base >= levels[i]! - 0.3) idx = i;
  return idx;
}

/**
 * IFC elements → normalized PlanJSON (mode "b" of doc §4.5). Walls become centre lines from
 * their plan footprint (minimum-area rectangle), doors/windows/empty openings are attached to
 * the nearest wall, IfcSpace names name the detected rooms.
 */
export function ifcElementsToPlan(
  elements: readonly IfcElement[],
  storeys: readonly IfcStorey[],
  opt: { fileName: string; name?: string },
): IfcPlanResult {
  const warnings: string[] = [];
  let skipped = 0;
  const wallEls = elements.filter((e) => e.kind === "wall");
  if (!wallEls.length) throw new Error("IFC dosyasında duvar (IfcWall) bulunamadı.");

  // Floor levels: storey elevations, or the distinct wall bases when there are no storeys.
  const bases = wallEls.map((w) => w.minY).sort((a, b) => a - b);
  const levels = storeys.length
    ? [...storeys].sort((a, b) => a.elevation - b.elevation).map((s) => s.elevation)
    : bases.filter((b, i) => i === 0 || b - bases[i - 1]! > 1.5);
  const levelNames = storeys.length
    ? [...storeys].sort((a, b) => a.elevation - b.elevation).map((s) => s.name)
    : levels.map((_, i) => (i === 0 ? "Zemin kat" : `${i}. kat`));
  // A storey is kept only if walls stand on it.
  const used = [...new Set(wallEls.map((w) => floorIndex(w.minY, levels)))].sort((a, b) => a - b);

  const floors: Floor[] = [];
  const nameRooms: { floor: number; rooms: Room[] }[] = [];
  let wallCount = 0;
  let openingCount = 0;
  for (const [fi, li] of used.entries()) {
    const level = levels[li] ?? 0;
    const on = (e: IfcElement) => floorIndex(e.minY, levels) === li;
    const lines: WallLine[] = [];
    for (const e of wallEls.filter(on)) {
      const r = minAreaRect(e.pts);
      if (!r || r.length < 0.2 || r.width < 0.02 || r.width > 1) {
        skipped++;
        continue;
      }
      const h = r.length / 2;
      lines.push({
        a: { x: r.center.x - r.u.x * h, y: r.center.y - r.u.y * h },
        b: { x: r.center.x + r.u.x * h, y: r.center.y + r.u.y * h },
        t: r.width,
        h: e.maxY - e.minY,
        base: e.minY,
        name: e.name,
      });
    }
    joinWallEnds(lines);
    const thick = lines.map((l) => l.t).sort((a, b) => a - b);
    const exteriorT = thick[Math.floor(thick.length * 0.9)] ?? 0.25;
    const walls: Wall[] = lines.map((l, i) => ({
      id: `w${i}`,
      a: l.a,
      b: l.b,
      kind: l.t >= exteriorT * 0.7 ? "exterior" : "interior",
      thickness: Math.round(l.t * 1000) / 1000,
      height: Math.round(l.h * 100) / 100 || 2.7,
    }));

    const openings: Opening[] = [];
    // Doors and windows; empty openings only where no door/window fills them.
    const fills = elements.filter((e) => on(e) && (e.kind === "door" || e.kind === "window"));
    const empties = elements.filter((e) => on(e) && e.kind === "opening");
    const fillRects = fills.map((f) => ({ f, r: minAreaRect(f.pts) }));
    const candidates = [
      ...fillRects,
      ...empties
        .map((f) => ({ f, r: minAreaRect(f.pts) }))
        .filter(
          ({ r }) => r && !fillRects.some((x) => x.r && len(sub(x.r.center, r.center)) < 0.3),
        ),
    ];
    for (const { f, r } of candidates) {
      if (!r) {
        skipped++;
        continue;
      }
      // Host: the wall whose centre line passes closest to the opening centre.
      let host = -1;
      let bestD = Infinity;
      walls.forEach((w, i) => {
        const d = distToSeg(r.center, w.a, w.b);
        if (d <= w.thickness / 2 + 0.15 && d < bestD) {
          bestD = d;
          host = i;
        }
      });
      if (host < 0) {
        skipped++;
        continue;
      }
      const w = walls[host]!;
      const wv = sub(w.b, w.a);
      const wl = len(wv);
      const wu = { x: wv.x / wl, y: wv.y / wl };
      // Width along the wall (an empty opening's box is as deep as the wall).
      const along = Math.abs(dot(r.u, wu)) > 0.7 ? r.length : r.width;
      const width = Math.round(along * 100) / 100;
      const height = Math.round((f.maxY - f.minY) * 100) / 100;
      const sill = Math.max(0, Math.round((f.minY - level) * 100) / 100);
      const type: Opening["type"] =
        f.kind === "window"
          ? "window"
          : f.kind === "opening"
            ? "passage"
            : width > 1.3
              ? "balcony_door"
              : "door";
      openings.push({
        id: `o${openings.length}`,
        wallId: w.id,
        type,
        offset: Math.max(width / 2, Math.min(wl - width / 2, dot(sub(r.center, w.a), wu))),
        width,
        height: height || (type === "window" ? 1.3 : 2.1),
        sill: type === "window" ? sill || 0.9 : 0,
        swing: type === "door" ? (f.swing ?? "left") : "none",
        swingSide: "front",
      });
    }
    wallCount += walls.length;
    openingCount += openings.length;

    const labels: Room[] = [];
    for (const s of elements.filter((e) => e.kind === "space" && on(e))) {
      const r = minAreaRect(s.pts);
      if (!r || !s.name) continue;
      // Inside an L-shaped space the rectangle centre may fall outside: use a footprint
      // point near the centroid instead.
      const c = s.pts.reduce(
        (acc, p) => ({ x: acc.x + p.x / s.pts.length, y: acc.y + p.y / s.pts.length }),
        { x: 0, y: 0 },
      );
      const room = roomFromText(s.name) ?? { name: s.name, type: "other" as const };
      labels.push({
        id: `space_${s.id}`,
        name: cleanName(s.name, room.name),
        type: room.type,
        polygon: [c, { x: c.x + 0.01, y: c.y }, { x: c.x, y: c.y + 0.01 }],
        floorMaterial: floorFor(room.type),
        wallMaterial: "paint_white",
      });
    }
    nameRooms.push({ floor: fi, rooms: labels });
    floors.push({
      id: `f${fi}`,
      name: levelNames[li] ?? `${fi}. kat`,
      elevation: Math.round(level * 100) / 100,
      walls,
      openings,
      rooms: [],
      furniture: [],
    });
  }

  const plan: Plan = {
    version: 1,
    id: `import_${Date.now().toString(36)}`,
    name: opt.name ?? opt.fileName.replace(/\.[^.]+$/, ""),
    source: { format: "ifc", fileName: opt.fileName },
    floors,
    settings: { defaultWallHeight: 2.7, northAngle: 0, timeOfDay: 14 },
  };
  const result = normalizePlan(plan, { mergeDistance: 0.05 });
  const out: Plan = {
    ...result.plan,
    floors: result.plan.floors.map((floor, fi) => {
      const labels = nameRooms.find((n) => n.floor === fi)?.rooms ?? [];
      const named = floor.rooms.map((r) => {
        const label = labels.find((l) => pointIn(l.polygon[0]!, r.polygon));
        return label
          ? { ...r, name: label.name, type: label.type, floorMaterial: label.floorMaterial }
          : r;
      });
      return { ...floor, rooms: dedupeNames(named) };
    }),
  };
  if (skipped)
    warnings.push(`${skipped} IFC elemanı plana çevrilemedi (eğri veya tanınmayan geometri).`);
  return {
    plan: out,
    warnings: [...warnings, ...result.warnings],
    report: {
      walls: wallCount,
      openings: openingCount,
      spaces: elements.filter((e) => e.kind === "space").length,
      floors: floors.length,
      skipped,
    },
  };
}

/** Keeps the file's own space name ("Yatak Odası 1"), only tidying whitespace. */
const cleanName = (raw: string, fallback: string) => raw.replace(/\s+/g, " ").trim() || fallback;
