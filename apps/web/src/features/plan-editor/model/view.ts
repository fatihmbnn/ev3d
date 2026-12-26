import type { Vec2, Wall } from "@ev3d/plan-core";
import { decimal } from "../../../i18n";

export interface ViewTransform {
  /** Pixels per metre. */
  scale: number;
  x: number;
  y: number;
}

export const MIN_SCALE = 5;
export const MAX_SCALE = 600;

export const toScreen = (v: ViewTransform, p: Vec2): Vec2 => ({
  x: v.x + p.x * v.scale,
  y: v.y + p.y * v.scale,
});

export const toWorld = (v: ViewTransform, s: Vec2): Vec2 => ({
  x: (s.x - v.x) / v.scale,
  y: (s.y - v.y) / v.scale,
});

/** Zooms by `factor` keeping the world point under `screen` fixed. */
export function zoomAt(v: ViewTransform, screen: Vec2, factor: number): ViewTransform {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const world = toWorld(v, screen);
  return { scale, x: screen.x - world.x * scale, y: screen.y - world.y * scale };
}

/** View that fits all walls into a `width`×`height` canvas with a margin; a default for none. */
export function fitView(
  walls: readonly Wall[],
  width: number,
  height: number,
  margin = 60,
): ViewTransform {
  if (!walls.length || width <= 0 || height <= 0) return { scale: 50, x: margin, y: margin };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    for (const p of [w.a, w.b]) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = Math.min(
    MAX_SCALE,
    Math.max(MIN_SCALE, Math.min((width - 2 * margin) / spanX, (height - 2 * margin) / spanY)),
  );
  return {
    scale,
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: height / 2 - ((minY + maxY) / 2) * scale,
  };
}

/** Length label in Turkish style: "3,45 m". */
export const formatMeters = (m: number, digits = 2) => `${decimal(m, digits)} m`;

export const formatArea = (m2: number) => `${decimal(m2, 1)} m²`;
