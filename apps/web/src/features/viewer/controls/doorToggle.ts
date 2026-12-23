import { useDoorHint } from "../house/doors";

/** Doors to open or close by hand (key, click or button); WalkDoors empties it every frame. */
export const doorToggles = new Set<string>();

export function toggleNearDoor() {
  const near = useDoorHint.getState().near;
  if (near) doorToggles.add(near.id);
}
