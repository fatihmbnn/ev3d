import type { Opening, Wall } from "./schema";

export function wall(
  id: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  thickness = 0.2,
): Wall {
  return { id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness, height: 2.7, kind: "interior" };
}

export function opening(
  id: string,
  wallId: string,
  offset: number,
  width: number,
  height: number,
  sill = 0,
): Opening {
  return {
    id,
    wallId,
    type: sill > 0 ? "window" : "door",
    offset,
    width,
    height,
    sill,
    swing: "none",
    swingSide: "front",
  };
}
