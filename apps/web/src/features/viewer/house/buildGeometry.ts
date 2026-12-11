import {
  baseboardSegments,
  buildWallSolids,
  ensureCCW,
  insetRoomPolygon,
  type Floor,
  type Room,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from "three";

/**
 * Plain triangle soup with per-face normals. Coordinates follow the plan convention:
 * plan (x, y) → world (x, height, y).
 */
class MeshBuffer {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];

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
function toGeometry(buffers: MeshBuffer[]): BufferGeometry {
  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  let start = 0;
  buffers.forEach((b, index) => {
    positions.push(...b.positions);
    normals.push(...b.normals);
    uvs.push(...b.uvs);
    geometry.addGroup(start, b.vertexCount, index);
    start += b.vertexCount;
  });
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export const WALL_GROUP_LEFT = 0;
export const WALL_GROUP_RIGHT = 1;

/**
 * All walls of a floor as one geometry. Group 0 holds faces on the left side of each wall
 * (relative to a→b) plus caps, group 1 the right side, so each side can get its own paint.
 */
export function buildWallsGeometry(floor: Pick<Floor, "walls" | "openings">): BufferGeometry {
  const left = new MeshBuffer();
  const right = new MeshBuffer();
  for (const solid of buildWallSolids(floor.walls, floor.openings)) {
    const { polygon, y0, y1, wall, normal } = solid;
    const lateral = (p: Vec2, q: Vec2) =>
      ((p.x + q.x) / 2 - wall.a.x) * normal.x + ((p.y + q.y) / 2 - wall.a.y) * normal.y;
    left.pushPrism(polygon, y0, y1, y0 > 1e-6, (p, q) => lateral(p, q) >= 0);
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i]!;
      const q = polygon[(i + 1) % polygon.length]!;
      if (lateral(p, q) < 0) right.pushSideQuad(p, q, y0, y1);
    }
  }
  return toGeometry([left, right]);
}

/** Room floor (or ceiling) shrunk to the inner wall faces. */
export function buildRoomSurface(
  rooms: readonly Room[],
  walls: readonly Wall[],
  y: number,
  facing: "up" | "down",
): BufferGeometry {
  const buffer = new MeshBuffer();
  for (const room of rooms) {
    const inner = ensureCCW(insetRoomPolygon(room.polygon, walls));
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
