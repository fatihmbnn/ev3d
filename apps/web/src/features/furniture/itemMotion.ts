import { buildupNow } from "../viewer/buildup/buildup";
import { mountedScale } from "../viewer/house/wallView";

/** Height from which items come down during the build-up. */
const LIFT = 0.55;

export interface ItemMotion {
  /** Factor on the size, never 0 (a singular matrix breaks the normals). */
  scale: number;
  /** Extra height in metres. */
  lift: number;
}

/** Where an item is right now relative to its place; null when it simply stands there. */
export function itemMotion(id: string): ItemMotion | null {
  const b = buildupNow();
  const mounted = mountedScale(id);
  if (!b) return mounted === 1 ? null : { scale: Math.max(mounted, 0.001), lift: 0 };
  const k = b.timeline.item(b.t, id);
  return { scale: Math.max(k * mounted, 0.001), lift: LIFT * Math.max(0, 1 - k) };
}
