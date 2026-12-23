import { buildupNow } from "../viewer/buildup/buildup";
import { mountedKeep, sunk } from "../viewer/house/wallView";

/** Height from which items come down during the build-up. */
const LIFT = 0.55;

export interface ItemMotion {
  /** Factor on the size, never 0 (a singular matrix breaks the normals). */
  scale: number;
  /** Factor on the height alone: what hangs on a wall sinks with it. */
  flat: number;
  /** Extra height in metres. */
  lift: number;
}

/** Where an item at height `y` is right now relative to its place; null when it is just there. */
export function itemMotion(id: string, y: number): ItemMotion | null {
  const b = buildupNow();
  const keep = mountedKeep(id);
  if (!b && keep === 1) return null;
  const k = b ? b.timeline.item(b.t, id) : 1;
  return {
    scale: keep <= 0 ? 0.001 : Math.max(k, 0.001),
    flat: Math.max(keep, 0.001),
    lift: LIFT * Math.max(0, 1 - k) + sunk(y, keep) - y,
  };
}
