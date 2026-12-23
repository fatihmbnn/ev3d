import { floorBounds, type Floor, type FurnitureInstance, type Placement } from "@ev3d/plan-core";
import type { CameraPose } from "../cameraPresets";

/** Seconds. The phases overlap a little so that something is always moving. */
const T = {
  /** The drawing alone. */
  paper: 1.1,
  floorSpread: 0.9,
  floor: 0.7,
  wallsAfter: 0.7,
  wallSpread: 1.7,
  wall: 1,
  pieceSpread: 1.3,
  piece: 0.55,
  item: 0.55,
  /** Quiet moment at the end. */
  settle: 0.9,
} as const;

export interface Timeline {
  total: number;
  /** Rise of the walls at a plan point, 0 … 1. */
  rise: (t: number, x: number, z: number) => number;
  /** Floor of a room, 0 … 1. */
  room: (t: number, roomId: string) => number;
  /** Something fitted into the walls at a plan point (door, window, railing), 0 … ~1. */
  piece: (t: number, x: number, z: number) => number;
  /** A furniture item, 0 … ~1. */
  item: (t: number, id: string) => number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (v: number) => 1 - (1 - clamp01(v)) ** 3;
export const easeInOut = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
/** Runs a little past the end and settles back. */
export const easeOutBack = (v: number, overshoot = 1.1) => {
  const x = clamp01(v) - 1;
  return v >= 1 ? 1 : v <= 0 ? 0 : 1 + (overshoot + 1) * x ** 3 + overshoot * x ** 2;
};

export interface TimelineItem {
  item: Pick<FurnitureInstance, "id" | "position" | "roomId">;
  /** Floor items come first, then what hangs on walls, then what stands on other items. */
  placement: Placement;
  /** Footprint area: big pieces come before small ones. */
  area: number;
}

const RANK: Record<Placement, number> = { floor: 0, wall: 1, ceiling: 1, on_surface: 2 };

/**
 * When every part of the house appears: drawing → floors → walls as a wave across the house →
 * doors and windows → furniture, room by room.
 */
export function buildTimeline(
  floor: Pick<Floor, "walls" | "openings" | "rooms" | "furniture">,
  items: readonly TimelineItem[],
): Timeline {
  const { min, max } = floorBounds(floor as Floor);
  const size = Math.max(max.x - min.x + (max.y - min.y), 1);
  /** 0 at one corner of the house, 1 at the opposite one. */
  const sweep = (x: number, z: number) => clamp01((x - min.x + (z - min.y)) / size);

  const middle = new Map(
    floor.rooms.map((r) => {
      const n = r.polygon.length || 1;
      const x = r.polygon.reduce((s, p) => s + p.x, 0) / n;
      const y = r.polygon.reduce((s, p) => s + p.y, 0) / n;
      return [r.id, sweep(x, y)] as const;
    }),
  );
  const wallsAt = T.paper + T.wallsAfter;
  const piecesAt = wallsAt + T.wallSpread + T.wall * 0.6;
  const itemsAt = piecesAt + T.pieceSpread * 0.8 + T.piece * 0.5;

  const order = [...items].sort((a, b) => {
    const room = (i: TimelineItem) =>
      (i.item.roomId ? middle.get(i.item.roomId) : undefined) ??
      sweep(i.item.position.x, i.item.position.z);
    return (
      room(a) - room(b) ||
      (a.item.roomId ?? "").localeCompare(b.item.roomId ?? "") ||
      RANK[a.placement] - RANK[b.placement] ||
      b.area - a.area
    );
  });
  const spread = order.length ? Math.min(5.5, Math.max(1.2, order.length * 0.085)) : 0;
  const starts = new Map(
    order.map((o, i) => [o.item.id, itemsAt + (spread * i) / Math.max(1, order.length)] as const),
  );
  const lastPiece = piecesAt + T.pieceSpread + T.piece;
  const lastItem = order.length ? itemsAt + spread + T.item : 0;

  return {
    total: Math.max(lastPiece, lastItem) + T.settle,
    rise: (t, x, z) => easeOut((t - wallsAt - sweep(x, z) * T.wallSpread) / T.wall),
    room: (t, id) => easeInOut((t - T.paper - (middle.get(id) ?? 0) * T.floorSpread) / T.floor),
    piece: (t, x, z) => easeOutBack((t - piecesAt - sweep(x, z) * T.pieceSpread) / T.piece, 0.9),
    item: (t, id) => easeOutBack((t - (starts.get(id) ?? itemsAt)) / T.item),
  };
}

/**
 * Camera during the build-up: starts high above the drawing, turned to the side, and glides
 * into the final view.
 */
export function buildCamera(progress: number, final: CameraPose): CameraPose {
  const k = easeInOut(progress);
  const [tx, ty, tz] = final.target;
  const d = [final.position[0] - tx, final.position[1] - ty, final.position[2] - tz] as const;
  const radius = Math.hypot(...d) || 1;
  const polar = Math.acos(Math.min(1, Math.max(-1, d[1] / radius)));
  const azimuth = Math.atan2(d[0], d[2]);
  const p = 0.22 + (polar - 0.22) * k;
  const a = azimuth - 1.15 * (1 - k);
  const r = radius * (1.12 - 0.12 * k);
  return {
    position: [
      tx + r * Math.sin(p) * Math.sin(a),
      ty + r * Math.cos(p),
      tz + r * Math.sin(p) * Math.cos(a),
    ],
    target: final.target,
  };
}
