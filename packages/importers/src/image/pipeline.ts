import type { Plan, Wall } from "@ev3d/plan-core";
import { prepareImage, rotateRaster, vectorizeWalls, type Progress } from "./classic";
import type { PxSegment } from "./graph";
import { maskSupport } from "./ml";
import { dimensionLabels, scaleFromDimensions, type OcrText } from "./ocr/parse";
import { openingTags, roomBlocks, scaleFromAreas } from "./ocr/labels";
import type { PxOpening } from "./openings";
import { findBalconies, type PxBalcony } from "./railings";
import { distanceTransform, type Raster, type RGBAImage } from "./raster";
import { axisOf, rotatePoint, segLength } from "./regularize";
import {
  buildPlan,
  labelForRoom,
  pointIn,
  scaleFromDoors,
  type PxLabel,
  type PxWall,
  dedupeNames,
  nameShafts,
  RAILING,
  roomDefaults,
} from "./toPlan";
import {
  furnishFloor,
  insetRoomPolygon,
  normalizePlan,
  polygonArea,
  type Plan as PlanT,
  type Room,
  type SpecLookup,
} from "@ev3d/plan-core";
import { recogniseSymbols, type DrawnItem } from "./symbols";
import { classicWallMask, removeSmallComponents } from "./wallMask";
import {
  hasSolidWalls,
  isOutlinePlot,
  neutralLines,
  outlineWallMask,
  upscaleFactor,
  upscaleRGBA,
  withoutColour,
} from "./outlineWalls";

export type ChannelStatus = "ok" | "off" | "unavailable" | "failed";

/** Wall segmentation network: grey work image → 0/1 wall mask of the same size, or null. */
export type WallSegmenter = (gray: Raster) => Promise<Raster | null>;

export interface Geometry {
  /** Image the coordinates refer to (perspective-corrected when a photo was detected). */
  image: RGBAImage;
  paper: { x: number; y: number }[] | null;
  deskew: number;
  walls: PxWall[];
  openings: PxOpening[];
  /** Thin-line mask in the deskewed frame and its scale to `image` (mask px per image px). */
  lines: Raster;
  lineScale: number;
  /** Areas closed off by railing lines outside the house (candidates, see finishPlan). */
  balconies: PxBalcony[];
  wallThickness: number;
  ml: ChannelStatus;
  mlMessage?: string;
  /** How the walls were drawn: thick dark strokes or coloured outlines (CAD plot). */
  style: "ink" | "outline";
  /** Factor the input was enlarged by before the analysis (coordinates are in `image`). */
  upscale: number;
}

/** Confidence levels (doc §7: < 0.6 is highlighted in the editor). */
export const CONFIDENCE = { both: 0.9, classicLong: 0.7, single: 0.5 } as const;

/** `s` runs along `o` (within `tol`), most of its length beside it: the same wall seen twice. */
function sameWall(s: PxWall, o: PxWall, tol: number): boolean {
  const L = segLength(o) || 1;
  const u = { x: (o.b.x - o.a.x) / L, y: (o.b.y - o.a.y) / L };
  const along = (p: { x: number; y: number }) => (p.x - o.a.x) * u.x + (p.y - o.a.y) * u.y;
  const across = (p: { x: number; y: number }) =>
    Math.abs((p.x - o.a.x) * u.y - (p.y - o.a.y) * u.x);
  if (across(s.a) > tol || across(s.b) > tol) return false;
  const [t0, t1] = [along(s.a), along(s.b)].sort((p, q) => p - q) as [number, number];
  return Math.min(t1, L) - Math.max(t0, 0) > 0.7 * (t1 - t0);
}

/**
 * Walls only the model sees, on a plan whose walls are drawn solid: a real one runs from wall to
 * wall, the back of a sofa or a bed ends in the room.
 */
function closedWalls(extra: PxWall[], walls: readonly PxWall[], tol: number): PxWall[] {
  const distance = (p: { x: number; y: number }, s: PxWall) => {
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const t = ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / (dx * dx + dy * dy || 1);
    const k = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (s.a.x + k * dx), p.y - (s.a.y + k * dy));
  };
  let kept = extra;
  for (;;) {
    const next = kept.filter((s) =>
      [s.a, s.b].every((p) => [...walls, ...kept].some((o) => o !== s && distance(p, o) <= tol)),
    );
    if (next.length === kept.length) return kept;
    kept = next;
  }
}

/**
 * Classic CV walls, checked against the ML wall mask when the model is available: walls both
 * channels see get high confidence, walls only one channel sees stay low (yellow). Without the
 * model the analysis continues with the classic channel alone.
 */
export async function analyzeGeometry(
  input: RGBAImage,
  opts: { segmentWalls?: WallSegmenter; onProgress?: Progress } = {},
): Promise<Geometry> {
  const onProgress = opts.onProgress;
  // Small screenshots of colour CAD plots are enlarged first: their walls are two thin lines a
  // few pixels apart and their text is tiny. Coordinates then refer to the enlarged image.
  // Solid dark walls settle it: coloured furniture or rooms do not make a plan a colour plot.
  const solid = hasSolidWalls(input);
  const up = !solid && isOutlinePlot(input) ? upscaleFactor(input.width, input.height) : 1;
  const prep = prepareImage(up > 1 ? upscaleRGBA(input, up) : input, onProgress);
  onProgress?.("Duvarlar ayıklanıyor", 0.1);
  // Walls drawn as coloured outlines (CAD plots) need their own mask; otherwise walls are the
  // thick dark strokes.
  const outline = !solid && prep.factor === 1 ? outlineWallMask(prep.image) : null;
  const wm = outline ?? classicWallMask(prep.ink);
  onProgress?.("Duvarlar vektörleştiriliyor", 0.2);
  // On colour plots the door arcs and window glass are black/grey; coloured strokes are
  // hatching (wet areas, balconies) and must not count as opening evidence.
  const thin = outline ? withoutColour(prep.thin, prep.image) : prep.thin;
  const v = vectorizeWalls(wm.mask, thin, wm.maxHalfWidth, !!outline);
  const T = v.wallThickness;

  let ml: ChannelStatus = opts.segmentWalls ? "ok" : "off";
  let mlMessage: string | undefined;
  let mlMask: Raster | null = null;
  if (opts.segmentWalls) {
    onProgress?.("Yapay zekâ duvar maskesi", 0.3);
    try {
      mlMask = await opts.segmentWalls(prep.work);
      if (!mlMask) ml = "unavailable";
    } catch (e) {
      ml = "failed";
      mlMessage = e instanceof Error ? e.message : String(e);
    }
  }

  // Work-frame point of a deskewed segment point.
  const toWork = (p: { x: number; y: number }) => rotatePoint(p, -v.deskew);
  let walls: PxWall[] = v.segments.map((s) => {
    const long = segLength(s) >= 2 * T;
    let confidence: number = long ? CONFIDENCE.classicLong : CONFIDENCE.single;
    if (mlMask) {
      const sup = maskSupport(mlMask, toWork(s.a), toWork(s.b), Math.ceil(T / 2) + 2);
      confidence = sup >= 0.6 ? CONFIDENCE.both : CONFIDENCE.single;
    }
    return { ...s, confidence };
  });

  if (mlMask) {
    // Walls only the model sees (faint or coloured walls the threshold missed): added, yellow.
    const cleaned = removeSmallComponents(mlMask, Math.max(12, 2 * T));
    const dt = distanceTransform(cleaned);
    const half: number[] = [];
    for (let i = 0; i < dt.length; i++) if (dt[i]! >= 1) half.push(dt[i]!);
    half.sort((a, b) => a - b);
    const maxHalf = half.length ? half[Math.floor(half.length * 0.95)]! : 0;
    if (maxHalf >= 1.5) {
      const mv = vectorizeWalls(cleaned, thin, maxHalf);
      const extra: PxWall[] = [];
      for (const s of mv.segments) {
        if (segLength(s) < 2 * T) continue;
        const a = rotatePoint(s.a, -mv.deskew);
        const b = rotatePoint(s.b, -mv.deskew);
        if (maskSupport(wm.mask, a, b, Math.ceil(T / 2) + 2) >= 0.3) continue;
        extra.push({
          a: rotatePoint(a, v.deskew),
          b: rotatePoint(b, v.deskew),
          thickness: s.thickness,
          confidence: CONFIDENCE.single,
        });
      }
      const fresh = extra.filter((e) => !walls.some((o) => sameWall(e, o, T)));
      walls.push(...(solid ? closedWalls(fresh, walls, 1.5 * T) : fresh));
    }
  }

  const symbols = outline ? neutralLines(prep.image) : thin;
  const lineFrame = v.deskew ? rotateRaster(symbols, v.deskew) : symbols;
  const balconies = findBalconies(lineFrame, walls, T);

  const f = 1 / prep.factor;
  const scalePt = (p: { x: number; y: number }) => ({ x: p.x * f, y: p.y * f });
  walls = walls.map((w) => ({
    ...w,
    a: scalePt(w.a),
    b: scalePt(w.b),
    thickness: w.thickness * f,
  }));
  return {
    image: prep.image,
    paper: prep.paper,
    deskew: v.deskew,
    walls,
    openings: v.openings.map((o) => ({ ...o, c: o.c * f, s: o.s * f, e: o.e * f })),
    lines: lineFrame,
    lineScale: prep.factor,
    balconies: balconies.map((b) => ({
      ...b,
      polygon: b.polygon.map(scalePt),
      segments: b.segments.map((s) => ({
        a: scalePt(s.a),
        b: scalePt(s.b),
        thickness: s.thickness * f,
      })),
    })),
    wallThickness: T * f,
    ml,
    mlMessage,
    style: outline ? "outline" : "ink",
    upscale: up,
  };
}

export type ScaleSource = "areas" | "dimensions" | "doors" | "thickness";

export interface AnalysisReport {
  ml: ChannelStatus;
  ocr: ChannelStatus;
  /** Local vision model text reading (optional, Ollama). */
  vlm?: ChannelStatus;
  scale: { source: ScaleSource; pixelsPerMeter: number; matches?: number };
  walls: number;
  lowConfidenceWalls: number;
  namedRooms: number;
  /** Room labels that carried an area, and opening size tags read. */
  areaLabels: number;
  /** Scales the written room areas agree on (net and centre-line hypotheses). */
  areaScales?: AreaScaleCandidate[];
  openingTags: number;
  /** Furniture symbols recognised in the drawing. */
  symbols: number;
  /** The symbols themselves, in plan metres. */
  items?: DrawnItem[];
}

/** Geometry + OCR texts (image pixels) → PlanJSON, warnings and a channel report. */
export function finishPlan(
  geo: Geometry,
  opts: {
    texts?: OcrText[] | null;
    ocr?: ChannelStatus;
    vlm?: ChannelStatus;
    fileName: string;
    backgroundImage?: string;
    name?: string;
    /** Furniture catalog: with it the symbols drawn in the rooms are placed as models. */
    specs?: SpecLookup;
  },
): { plan: Plan; warnings: string[]; report: AnalysisReport } {
  const rot = (t: OcrText): OcrText => {
    const c = rotatePoint({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 }, geo.deskew);
    const hw = (t.x1 - t.x0) / 2;
    const hh = (t.y1 - t.y0) / 2;
    return { ...t, x0: c.x - hw, x1: c.x + hw, y0: c.y - hh, y1: c.y + hh };
  };
  const texts = (opts.texts ?? []).map(rot);
  const vertical = (s: PxSegment) => axisOf(s) === "v";
  const horizontal = (s: PxSegment) => axisOf(s) === "h";
  const xs = geo.walls.filter(vertical).map((s) => (s.a.x + s.b.x) / 2);
  const ys = geo.walls.filter(horizontal).map((s) => (s.a.y + s.b.y) / 2);
  const doors = scaleFromDoors(geo.openings);
  const dims =
    xs.length && ys.length
      ? scaleFromDimensions(dimensionLabels(texts), xs, ys, { hint: doors })
      : null;
  let scale: AnalysisReport["scale"] = dims
    ? { source: "dimensions", pixelsPerMeter: dims.pixelsPerMeter, matches: dims.matches }
    : doors
      ? { source: "doors", pixelsPerMeter: doors }
      : { source: "thickness", pixelsPerMeter: geo.wallThickness / 0.25 };

  const labels = roomBlocks(texts);
  // A closed strip outside the house is a balcony when its railing is drawn as a double line or
  // a label in it says so; anything else (a title box, a stair) stays out of the plan.
  const balconies = geo.balconies.filter(
    (b) => b.double || labels.some((l) => l.type === "balcony" && pointIn(l, b.polygon)),
  );
  const railings = balconies.flatMap((b) =>
    b.segments.map((g) => ({ ...g, confidence: 0.8, railing: true })),
  );
  const tags = openingTags(texts);
  const build = (ppm: number) =>
    buildPlan({
      walls: [...geo.walls, ...railings],
      openings: geo.openings,
      balconies: balconies.map((b) => b.polygon),
      pixelsPerMeter: ppm,
      wallThickness: geo.wallThickness,
      labels,
      tags,
      fileName: opts.fileName,
      backgroundImage: opts.backgroundImage,
      deskew: geo.deskew,
      name: opts.name,
    });
  let { plan, warnings } = build(scale.pixelsPerMeter);

  // Areas written in the rooms give the scale when no dimension chain does (a chain is more
  // precise). Plans write either the net area (inside the walls, the architectural convention)
  // or the area up to the wall centre lines: the hypothesis whose labels agree best wins.
  let areaCandidates: AreaScaleCandidate[] = [];
  if (scale.source !== "dimensions") {
    const measured = measuredLabelAreas(plan, labels, scale.pixelsPerMeter);
    const px2 = scale.pixelsPerMeter ** 2;
    const net = scaleFromAreas(measured.map((r) => ({ area: r.area, areaPx: r.measured * px2 })));
    const centre = scaleFromAreas(measured.map((r) => ({ area: r.area, areaPx: r.gross * px2 })));
    areaCandidates = [
      ...(net ? [{ basis: "net" as const, ...net }] : []),
      ...(centre ? [{ basis: "centre" as const, ...centre }] : []),
    ];
    const areaScale = bestAreaScale(net, centre);
    // Two rooms cannot tell net from centre-line areas apart: three must agree, or two that
    // match each other closely and the scale the doors give.
    const pair =
      !!areaScale &&
      areaScale.matches === 2 &&
      areaScale.spread < 0.03 &&
      !!doors &&
      Math.abs(areaScale.pixelsPerMeter / doors - 1) < 0.1;
    if (areaScale && (areaScale.matches >= 3 || pair)) {
      const changed = Math.abs(areaScale.pixelsPerMeter / scale.pixelsPerMeter - 1) > 0.002;
      scale = {
        source: "areas",
        pixelsPerMeter: areaScale.pixelsPerMeter,
        matches: areaScale.matches,
      };
      if (changed) ({ plan, warnings } = build(scale.pixelsPerMeter));
    }
  }

  if (geo.style === "outline") {
    const mergeDistance = Math.max(0.08, (geo.wallThickness / scale.pixelsPerMeter) * 0.5);
    const kept = warnings.filter((w) => !/duvar ucu açıkta/.test(w));
    dropTwinWalls(plan.floors[0]!);
    plan = normalizePlan(plan, { mergeDistance }).plan;
    trimNeighbours(plan.floors[0]!);
    const cleaned = normalizePlan(plan, { mergeDistance });
    plan = cleaned.plan;
    warnings = [...new Set([...kept, ...cleaned.warnings])];
    // Rooms found by the second pass: small closed ones are shafts too, numbered anew.
    const f = plan.floors[0]!;
    f.rooms = dedupeNames(
      nameShafts(f.rooms, f.walls, f.openings).map((r) =>
        /^Şaft \d+$/.test(r.name) ? { ...r, name: "Şaft" } : r,
      ),
    );
  }

  // Furniture symbols: they tell what unnamed rooms are and are placed as catalog models.
  const floor = plan.floors[0]!;
  const found = recogniseSymbols({
    lines: geo.lines,
    ppm: scale.pixelsPerMeter * geo.lineScale,
    floor,
    texts: texts
      // Rings (burners, chairs) read as "OO" are no text.
      .filter(
        (t) =>
          t.confidence >= 80 &&
          /[\p{L}\d]{2,}/u.test(t.text) &&
          !/^[^\p{L}1-9]*[Oo0]{1,3}[^\p{L}1-9]*$/u.test(t.text),
      )
      .filter((t) => Math.min(t.x1 - t.x0, t.y1 - t.y0) < 0.35 * scale.pixelsPerMeter)
      .map((t) => ({
        x0: t.x0 * geo.lineScale,
        y0: t.y0 * geo.lineScale,
        x1: t.x1 * geo.lineScale,
        y1: t.y1 * geo.lineScale,
      })),
  });
  const furnishedRooms = new Set(found.items.map((i) => i.roomId));
  floor.rooms = dedupeNames(
    floor.rooms.map((r) => {
      if (!/^Oda \d+$/.test(r.name)) return r;
      const type =
        found.roomTypes.get(r.id) ??
        (!furnishedRooms.has(r.id) && doorCount(r, floor) >= 3 ? "hall" : null);
      if (!type) return r;
      // A washroom with a basin only, next to a separate toilet.
      const lavabo =
        type === "wc" && !found.items.some((i) => i.roomId === r.id && i.kind === "toilet");
      const name = lavabo ? "Lavabo" : (ROOM_NAMES[type] ?? r.name);
      return { ...r, ...roomDefaults(type), name, type };
    }),
  );
  floor.walls = balconyParapets(floor, geo.style);
  if (opts.specs)
    floor.furniture = furnishFloor(floor, found.items, opts.specs, {
      wallHeight: plan.settings.defaultWallHeight,
    });

  const notes: string[] = [];
  if (floor.furniture.length)
    notes.push(
      `Çizimde ${found.items.length} eşya tanındı ve yerleştirildi; 3D görünümde kontrol et. ` +
        "Eşyası çizilmemiş odaları 3D'de Eşyalar → Boş odaları döşe ile doldurabilirsin.",
    );
  if (geo.ml === "unavailable" || geo.ml === "failed")
    notes.push("Yapay zekâ modeli yüklenemedi; analiz klasik yöntem ve OCR ile yapıldı.");
  if (scale.source === "doors")
    notes.push(
      "Ölçek kapı genişliğinden (90 cm) tahmin edildi; bilinen bir ölçüyle kalibre et (K).",
    );
  if (scale.source === "thickness")
    notes.push("Ölçek bulunamadı, duvar kalınlığından tahmin edildi; mutlaka kalibre et (K).");
  const low = geo.walls.filter((w) => w.confidence < 0.6).length;
  if (low) notes.push(`${low} duvar düşük güvenli (sarı): kontrol et.`);
  const ocr = opts.ocr ?? (opts.texts ? "ok" : "off");
  return {
    plan,
    warnings: [...notes, ...warnings],
    report: {
      ml: geo.ml,
      ocr,
      ...(opts.vlm ? { vlm: opts.vlm } : {}),
      scale,
      walls: geo.walls.length,
      lowConfidenceWalls: low,
      namedRooms: labels.length,
      areaLabels: labels.filter((l) => l.area !== undefined).length,
      areaScales: areaCandidates,
      openingTags: tags.length,
      symbols: found.items.length,
      items: found.items,
    },
  };
}

const ROOM_NAMES: Partial<Record<Room["type"], string>> = {
  living: "Salon",
  kitchen: "Mutfak",
  bedroom: "Yatak Odası",
  bathroom: "Banyo",
  wc: "WC",
  hall: "Hol",
};

/**
 * Outer sides of a balcony are parapets, not walls to the ceiling. In a plot of outlines both look
 * the same; in filled drawings a balcony side as thick as the house walls is meant as a wall.
 */
function balconyParapets(floor: PlanT["floors"][number], style: Geometry["style"]) {
  const balconies = floor.rooms.filter((r) => r.type === "balcony");
  if (!balconies.length) return floor.walls;
  const outer = Math.max(...floor.walls.map((w) => w.thickness));
  return floor.walls.map((w) => {
    if (w.kind === "railing" || floor.openings.some((o) => o.wallId === w.id)) return w;
    if (style === "ink" && w.thickness > 0.6 * outer) return w;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const n = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
    const off = w.thickness / 2 + 0.12;
    const beside = [off, -off].map((k) => {
      const p = { x: (w.a.x + w.b.x) / 2 + n.x * k, y: (w.a.y + w.b.y) / 2 + n.y * k };
      return floor.rooms.find((r) => pointIn(p, r.polygon));
    });
    const balcony = beside.find((r) => r?.type === "balcony");
    if (!balcony || beside.some((r) => r && r.type !== "balcony")) return w;
    return { ...w, kind: "railing" as const, ...RAILING };
  });
}

/** Rooms on either side of a wall, sampled along its length (or the part around `at`). */
function roomsBeside(floor: PlanT["floors"][number], w: Wall, at?: { offset: number }): boolean {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
  const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const off = w.thickness / 2 + 0.12;
  const along = at ? [at.offset] : [0.1, 0.3, 0.5, 0.7, 0.9].map((t) => t * L);
  return along.some((s) =>
    [off, -off].some((k) => {
      const p = { x: w.a.x + d.x * s - d.y * k, y: w.a.y + d.y * s + d.x * k };
      return floor.rooms.some((r) => pointIn(p, r.polygon));
    }),
  );
}

/**
 * Lines that run along the outside of a wall (stair treads, a finish layer) can pass for a second
 * wall: the outer one of two parallel walls whose faces almost touch goes, with its openings.
 */
export function dropTwinWalls(floor: PlanT["floors"][number]): void {
  const GAP = 0.15;
  const outer = floor.walls.filter((w) => {
    if (w.kind === "railing") return false;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    /** Position along `w` and signed distance from its centre line. */
    const local = (p: { x: number; y: number }) => {
      const v = { x: p.x - w.a.x, y: p.y - w.a.y };
      return { s: v.x * d.x + v.y * d.y, l: v.y * d.x - v.x * d.y };
    };
    return [1, -1].some((side) => {
      let covered = 0;
      for (const o of floor.walls) {
        if (o === w || o.kind === "railing") continue;
        const a = local(o.a);
        const b = local(o.b);
        if (Math.abs(a.l - b.l) > 0.05 * Math.abs(a.s - b.s)) continue;
        const l = ((a.l + b.l) / 2) * side;
        if (l <= 0.05 || l - (w.thickness + o.thickness) / 2 > GAP) continue;
        covered += Math.max(0, Math.min(L, Math.max(a.s, b.s)) - Math.max(0, Math.min(a.s, b.s)));
      }
      if (covered < 0.7 * L) return false;
      // Nothing but the street on its other side.
      const off = -side * (w.thickness / 2 + 0.12);
      return [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => {
        const p = { x: w.a.x + d.x * t * L - d.y * off, y: w.a.y + d.y * t * L + d.x * off };
        return !floor.rooms.some((r) => pointIn(p, r.polygon));
      });
    });
  });
  if (!outer.length) return;
  floor.walls = floor.walls.filter((w) => !outer.includes(w));
  floor.openings = floor.openings.filter((o) => floor.walls.some((w) => w.id === o.wallId));
}

/**
 * A plot of one flat shows the beginnings of its neighbours (stairs, lift, next flat), cut off by
 * the edge of the picture: loose wall ends that enclose nothing, and their openings, are dropped.
 */
export function trimNeighbours(floor: PlanT["floors"][number]): void {
  if (floor.rooms.length < 3) return;
  const near = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(p.x - q.x, p.y - q.y) < 0.05;
  for (;;) {
    const loose = floor.walls.find((w) => {
      const free = [w.a, w.b].some(
        (p) => !floor.walls.some((o) => o !== w && (near(o.a, p) || near(o.b, p))),
      );
      // A sliver left over from hatching or a frame, not a wall nib.
      const sliver = w.thickness <= 0.1 && Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) < 0.5;
      return free && (sliver || !roomsBeside(floor, w));
    });
    if (!loose) break;
    floor.walls = floor.walls.filter((w) => w !== loose);
  }
  floor.openings = floor.openings.filter((o) => {
    const w = floor.walls.find((x) => x.id === o.wallId);
    return w && (o.type !== "passage" || roomsBeside(floor, w, o));
  });
}

/** Doors and passages in the walls of a room. */
function doorCount(room: Room, floor: PlanT["floors"][number]): number {
  return floor.openings.filter((o) => {
    if (o.type === "window") return false;
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) return false;
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const off = w.thickness / 2 + 0.15;
    return [off, -off].some((k) =>
      pointIn(
        { x: w.a.x + d.x * o.offset - d.y * k, y: w.a.y + d.y * o.offset + d.x * k },
        room.polygon,
      ),
    );
  }).length;
}

/** Whole pipeline in one call (Node tests, scoring). */
export async function analyzeImage(
  input: RGBAImage,
  opts: {
    fileName: string;
    segmentWalls?: WallSegmenter;
    recognize?: (image: RGBAImage) => Promise<OcrText[]>;
    onProgress?: Progress;
  },
) {
  const geo = await analyzeGeometry(input, opts);
  let texts: OcrText[] | null = null;
  let ocr: ChannelStatus = "off";
  if (opts.recognize) {
    try {
      texts = await opts.recognize(geo.image);
      ocr = "ok";
    } catch {
      ocr = "failed";
    }
  }
  return { geometry: geo, ...finishPlan(geo, { texts, ocr, fileName: opts.fileName }) };
}

/**
 * For every room whose label carries an area: the measured net area (m², inside the wall faces,
 * at the plan's current scale), the area up to the wall centre lines and the written area.
 */
export function measuredLabelAreas(plan: PlanT, labels: readonly PxLabel[], ppm: number) {
  const floor = plan.floors[0]!;
  const out: { name: string; area: number; measured: number; gross: number }[] = [];
  for (const r of floor.rooms) {
    const inner = insetRoomPolygon(r.polygon, floor.walls);
    const l = labelForRoom(r.polygon, labels, ppm, Math.abs(polygonArea(inner)));
    if (!l || l.area === undefined) continue;
    out.push({
      name: l.name,
      area: l.area,
      measured: Math.abs(polygonArea(inner)),
      gross: Math.abs(polygonArea(r.polygon)),
    });
  }
  return out;
}

/**
 * Net areas (inside the walls) are the architectural convention: they win unless clearly
 * fewer rooms agree with them than with centre-line areas.
 */
function bestAreaScale(
  net: ReturnType<typeof scaleFromAreas>,
  centre: ReturnType<typeof scaleFromAreas>,
): ReturnType<typeof scaleFromAreas> {
  if (!net) return centre;
  if (!centre) return net;
  return net.matches >= 3 && net.matches >= 0.75 * centre.matches ? net : centre;
}

export interface AreaScaleCandidate {
  basis: "net" | "centre";
  pixelsPerMeter: number;
  matches: number;
  spread: number;
}
