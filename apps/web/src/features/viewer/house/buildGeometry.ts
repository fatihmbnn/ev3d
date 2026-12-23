import {
  baseboardSegments,
  buildWallSolids,
  ensureCCW,
  insetRoomPolygon,
  pointInPolygon,
  type Floor,
  type Room,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from "three";

/**
 * CPU-side labels of a geometry's vertices, used to move parts of the merged house (doors,
 * build-up, lowered walls) without splitting it into more draw calls.
 */
export interface VertexTags {
  /** Part the vertex belongs to: index of a wall, room or joinery piece, −1 = none. */
  piece: Int16Array;
  /** Bottom height of the box or prism the vertex belongs to. */
  base: Float32Array;
}

// Not in `userData`: the GLB exporter would write that into the file.
const tagStore = new WeakMap<BufferGeometry, VertexTags>();
export const vertexTags = (g: BufferGeometry): VertexTags | undefined => tagStore.get(g);
export const setVertexTags = (g: BufferGeometry, tags: VertexTags) => void tagStore.set(g, tags);

/** Joins the labels of geometries merged in this order. */
export function joinTags(geometries: readonly BufferGeometry[]): VertexTags {
  const counts = geometries.map((g) => g.getAttribute("position").count);
  const total = counts.reduce((a, b) => a + b, 0);
  const out: VertexTags = { piece: new Int16Array(total).fill(-1), base: new Float32Array(total) };
  let start = 0;
  geometries.forEach((g, i) => {
    const t = vertexTags(g);
    if (t) {
      out.piece.set(t.piece, start);
      out.base.set(t.base, start);
    }
    start += counts[i]!;
  });
  return out;
}

/**
 * Plain triangle soup with per-face normals. Coordinates follow the plan convention:
 * plan (x, y) → world (x, height, y).
 */
export class MeshBuffer {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  pieces: number[] = [];
  bases: number[] = [];
  /** Labels of the vertices pushed next, see VertexTags. */
  piece = -1;
  base = 0;

  get vertexCount() {
    return this.positions.length / 3;
  }

  pushTriangle(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    uv: [[number, number], [number, number], [number, number]],
  ) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    for (const p of [a, b, c]) this.positions.push(p[0], p[1], p[2]);
    for (let i = 0; i < 3; i++) this.normals.push(nx, ny, nz);
    for (const t of uv) this.uvs.push(t[0], t[1]);
    this.pieces.push(this.piece, this.piece, this.piece);
    this.bases.push(this.base, this.base, this.base);
  }

  /** Horizontal polygon at height y, facing up or down. UVs are world-scaled (1 m = 1). */
  pushHorizontalPolygon(poly: Vec2[], y: number, facing: "up" | "down") {
    const contour = poly.map((p) => new Vector2(p.x, p.y));
    for (const face of ShapeUtils.triangulateShape(contour, [])) {
      const tri = face.map((i) => poly[i]!);
      // In world space a counter-clockwise plan triangle faces down (plan y maps to +z).
      const ccw = ShapeUtils.area(tri.map((p) => new Vector2(p.x, p.y))) > 0;
      const ordered = ccw === (facing === "down") ? tri : [tri[0]!, tri[2]!, tri[1]!];
      const [a, b, c] = ordered.map((p) => [p.x, y, p.y] as [number, number, number]);
      const [ta, tb, tc] = ordered.map((p) => [p.x, -p.y] as [number, number]);
      this.pushTriangle(a!, b!, c!, [ta!, tb!, tc!]);
    }
  }

  /** Vertical quad on the edge p→q of a counter-clockwise footprint, facing outward. */
  pushSideQuad(p: Vec2, q: Vec2, y0: number, y1: number) {
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return;
    // u: world-consistent coordinate along the edge line, v: height.
    const ux = dx / len;
    const uy = dy / len;
    const up = p.x * ux + p.y * uy;
    const uq = up + len;
    const p0: [number, number, number] = [p.x, y0, p.y];
    const q0: [number, number, number] = [q.x, y0, q.y];
    const q1: [number, number, number] = [q.x, y1, q.y];
    const p1: [number, number, number] = [p.x, y1, p.y];
    this.pushTriangle(p0, q1, q0, [
      [up, y0],
      [uq, y1],
      [uq, y0],
    ]);
    this.pushTriangle(p0, p1, q1, [
      [up, y0],
      [up, y1],
      [uq, y1],
    ]);
  }

  /** Prism of a counter-clockwise footprint between y0 and y1. */
  pushPrism(
    poly: Vec2[],
    y0: number,
    y1: number,
    bottom: boolean,
    sideFilter?: (p: Vec2, q: Vec2) => boolean,
  ) {
    this.base = y0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      if (!sideFilter || sideFilter(p, q)) this.pushSideQuad(p, q, y0, y1);
    }
    this.pushHorizontalPolygon(poly, y1, "up");
    if (bottom) this.pushHorizontalPolygon(poly, y0, "down");
  }
}

/** Concatenates buffers into one geometry, one material group per buffer. */
export function toGeometry(buffers: MeshBuffer[]): BufferGeometry {
  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const pieces: number[] = [];
  const bases: number[] = [];
  let start = 0;
  buffers.forEach((b, index) => {
    positions.push(...b.positions);
    normals.push(...b.normals);
    uvs.push(...b.uvs);
    pieces.push(...b.pieces);
    bases.push(...b.bases);
    geometry.addGroup(start, b.vertexCount, index);
    start += b.vertexCount;
  });
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  setVertexTags(geometry, { piece: Int16Array.from(pieces), base: Float32Array.from(bases) });
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Material key of the cut faces on top of the walls and of faces outside every room. */
export const WALL_CAP = "cap";
export const WALL_OUTSIDE = "outside";

/** Room on the outer side of the edge p→q of a counter-clockwise wall footprint. */
function roomBeside(p: Vec2, q: Vec2, rooms: readonly Room[]): Room | undefined {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  // Outward normal of a counter-clockwise polygon edge.
  const n = { x: (q.y - p.y) / len, y: -(q.x - p.x) / len };
  const probe = { x: (p.x + q.x) / 2 + n.x * 0.04, y: (p.y + q.y) / 2 + n.y * 0.04 };
  return rooms.find((r) => pointInPolygon(probe, r.polygon));
}

/**
 * All walls of a floor as one geometry with one material group per finish: every side face gets
 * the wall finish of the room it faces, the cut faces on top get WALL_CAP. Railings are modelled
 * separately (see joinery.ts). `materials[i]` is the finish of group i; vertices are labelled
 * with the index of their wall.
 */
export function buildWallsGeometry(floor: Pick<Floor, "walls" | "openings" | "rooms">): {
  geometry: BufferGeometry;
  materials: string[];
} {
  const buffers = new Map<string, MeshBuffer>();
  const buffer = (key: string) => {
    let b = buffers.get(key);
    if (!b) buffers.set(key, (b = new MeshBuffer()));
    return b;
  };
  for (const solid of buildWallSolids(floor.walls, floor.openings)) {
    const { polygon, y0, y1, wall } = solid;
    if (wall.kind === "railing") continue;
    const index = floor.walls.findIndex((w) => w.id === wall.id);
    const tagged = (key: string) => {
      const b = buffer(key);
      b.piece = index;
      b.base = y0;
      return b;
    };
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i]!;
      const q = polygon[(i + 1) % polygon.length]!;
      const room = roomBeside(p, q, floor.rooms);
      // Balconies are outdoors: their side of the wall keeps the facade finish.
      const key = room && room.type !== "balcony" ? room.wallMaterial : WALL_OUTSIDE;
      tagged(key).pushSideQuad(p, q, y0, y1);
    }
    const cut = y1 > wall.height - 1e-3;
    if (cut || y0 > 1e-6)
      tagged(cut ? WALL_CAP : WALL_OUTSIDE).pushHorizontalPolygon(polygon, y1, "up");
    else {
      // Wall under a window: its top belongs to the facade, but looks like the cut faces beside
      // it once the wall is lowered to or below the sill. That face waits just under the top.
      const top = tagged(WALL_OUTSIDE);
      top.base = y1;
      top.pushHorizontalPolygon(polygon, y1, "up");
      tagged(WALL_CAP).pushHorizontalPolygon(polygon, y1 - 0.005, "up");
    }
    if (y0 > 1e-6) tagged(WALL_OUTSIDE).pushHorizontalPolygon(polygon, y0, "down");
  }
  return { geometry: toGeometry([...buffers.values()]), materials: [...buffers.keys()] };
}

/**
 * Floor strips inside doorways: rooms end at the wall faces, so without these the ground shows
 * through every door. Each strip continues the floor of one neighbour, a dry indoor room first.
 */
export function thresholdStrips(
  floor: Pick<Floor, "walls" | "openings" | "rooms">,
): { roomId: string; polygon: Vec2[] }[] {
  const wet = (r: Room) => r.type === "bathroom" || r.type === "wc" || r.type === "balcony";
  const out: { roomId: string; polygon: Vec2[] }[] = [];
  for (const o of floor.openings) {
    if (o.sill > 1e-6) continue;
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const d = { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
    const at = (s: number, l: number): Vec2 => ({
      x: w.a.x + d.x * s - d.y * l,
      y: w.a.y + d.y * s + d.x * l,
    });
    const beside = [1, -1]
      .map((side) => at(o.offset, side * (w.thickness / 2 + 0.1)))
      .map((p) => floor.rooms.find((r) => pointInPolygon(p, r.polygon)))
      .filter((r): r is Room => !!r);
    const room = beside.find((r) => !wet(r)) ?? beside[0];
    if (!room) continue;
    const h = w.thickness / 2 + 0.002;
    const s0 = o.offset - o.width / 2;
    const s1 = o.offset + o.width / 2;
    out.push({
      roomId: room.id,
      polygon: ensureCCW([at(s0, -h), at(s1, -h), at(s1, h), at(s0, h)]),
    });
  }
  return out;
}

/**
 * Room floors shrunk to the inner wall faces, or ceilings reaching into the walls (`inset`
 * false), so that no light shows through the seam along their top edge. Vertices are labelled
 * with the index of their room in `rooms`.
 */
export function buildRoomSurface(
  rooms: readonly Room[],
  walls: readonly Wall[],
  y: number,
  facing: "up" | "down",
  /** Extra polygons in the same plane (door thresholds), part of their room. */
  extra: readonly { roomId: string; polygon: Vec2[] }[] = [],
  inset = true,
): BufferGeometry {
  const buffer = new MeshBuffer();
  for (const { roomId, polygon } of extra) {
    buffer.piece = rooms.findIndex((r) => r.id === roomId);
    buffer.pushHorizontalPolygon(polygon, y, facing);
  }
  for (const [index, room] of rooms.entries()) {
    buffer.piece = index;
    const inner = ensureCCW(inset ? insetRoomPolygon(room.polygon, walls) : [...room.polygon]);
    if (inner.length >= 3) buffer.pushHorizontalPolygon(inner, y, facing);
  }
  return toGeometry([buffer]);
}

export const BASEBOARD_HEIGHT = 0.08;
export const BASEBOARD_DEPTH = 0.015;

export function buildBaseboardsGeometry(
  floor: Pick<Floor, "walls" | "openings" | "rooms">,
): BufferGeometry {
  const buffer = new MeshBuffer();
  for (const room of floor.rooms) {
    if (room.type === "balcony") continue;
    for (const seg of baseboardSegments(room.polygon, floor.walls, floor.openings)) {
      const off = { x: seg.inward.x * BASEBOARD_DEPTH, y: seg.inward.y * BASEBOARD_DEPTH };
      const box = ensureCCW([
        seg.a,
        seg.b,
        { x: seg.b.x + off.x, y: seg.b.y + off.y },
        { x: seg.a.x + off.x, y: seg.a.y + off.y },
      ]);
      buffer.pushPrism(box, 0, BASEBOARD_HEIGHT, false);
    }
  }
  return toGeometry([buffer]);
}
