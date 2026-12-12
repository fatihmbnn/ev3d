import {
  add,
  normalize,
  perp,
  scale,
  sub,
  type Opening,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";

/** 2D plan symbol of an opening, in plan metres. */
export interface OpeningSymbol {
  /** Rectangle cutting the wall (drawn in the floor colour). */
  gap: Vec2[];
  /** Door leaf from the hinge, open at 90°. */
  leaf?: [Vec2, Vec2];
  /** Swing arc: centre (hinge), radius, start angle and sweep in degrees (Konva convention). */
  arc?: { center: Vec2; radius: number; rotation: number; angle: number };
  /** Glass lines along the wall for windows. */
  glass?: [Vec2, Vec2][];
}

const DEG = 180 / Math.PI;

export function openingSymbol(wall: Wall, o: Opening): OpeningSymbol {
  const dir = normalize(sub(wall.b, wall.a));
  const n = perp(dir);
  const c = add(wall.a, scale(dir, o.offset));
  const half = o.width / 2;
  const t = wall.thickness / 2 + 0.005;
  const s = add(c, scale(dir, -half));
  const e = add(c, scale(dir, half));
  const gap = [
    add(s, scale(n, t)),
    add(e, scale(n, t)),
    add(e, scale(n, -t)),
    add(s, scale(n, -t)),
  ];
  const sym: OpeningSymbol = { gap };

  if (o.type === "window") {
    const g = wall.thickness / 6;
    sym.glass = [
      [add(s, scale(n, g)), add(e, scale(n, g))],
      [add(s, scale(n, -g)), add(e, scale(n, -g))],
    ];
    return sym;
  }
  if (o.type === "passage" || o.swing === "none") return sym;

  // Hinge on the left (towards wall.a) or right end; the leaf opens to the front (+n) or back.
  const hinge = o.swing === "left" ? s : e;
  const towardsFree = o.swing === "left" ? dir : scale(dir, -1);
  const side = o.swingSide === "back" ? -1 : 1;
  const hingeFace = add(hinge, scale(n, side * (wall.thickness / 2)));
  const open = scale(n, side);
  sym.leaf = [hingeFace, add(hingeFace, scale(open, o.width))];
  const a0 = Math.atan2(towardsFree.y, towardsFree.x) * DEG;
  const a1 = Math.atan2(open.y, open.x) * DEG;
  let sweep = a1 - a0;
  while (sweep > 180) sweep -= 360;
  while (sweep < -180) sweep += 360;
  sym.arc = {
    center: hingeFace,
    radius: o.width,
    rotation: sweep >= 0 ? a0 : a1,
    angle: Math.abs(sweep),
  };
  return sym;
}
