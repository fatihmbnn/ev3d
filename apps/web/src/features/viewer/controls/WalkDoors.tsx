import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import { doorToggles as toggles } from "./doorToggle";
import {
  DoorKeeper,
  doorInSight,
  doorTarget,
  useDoorHint,
  type Door,
  type Walker,
} from "../house/doors";

/** Below this opening the leaf blocks the way. */
export const BLOCKED_BELOW = 0.45;

/**
 * Doors while walking: closed at first, they open for someone walking up to them and close
 * behind them. A door moved by hand stays as it was left.
 */
export function WalkDoors({
  doors,
  walkerRef,
  active,
}: {
  doors: readonly Door[];
  walkerRef: RefObject<Walker | null>;
  active: boolean;
}) {
  const keeper = useMemo(() => new DoorKeeper(doors), [doors]);

  useEffect(
    () => () => {
      toggles.clear();
      useDoorHint.setState({ near: null });
    },
    [],
  );

  useFrame(() => {
    const w = walkerRef.current;
    if (!active || !w) return;
    keeper.step(w, toggles);
    // Not from the camera: at this point of the frame it is still where the orbit controls left it.
    const near = doorInSight(doors, w, { x: -Math.sin(w.yaw), z: -Math.cos(w.yaw) });
    const hint = near ? { id: near.id, open: doorTarget(near.id) > 0 } : null;
    const old = useDoorHint.getState().near;
    if (old?.id !== hint?.id || old?.open !== hint?.open) useDoorHint.setState({ near: hint });
  });

  return null;
}
