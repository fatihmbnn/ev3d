import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody, type RapierCollider } from "@react-three/rapier";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { doorToggles as toggles } from "./doorToggle";
import {
  DoorKeeper,
  doorInSight,
  doorPoint,
  doorTarget,
  doorValue,
  useDoorHint,
  type Door,
  type Walker,
} from "../house/doors";

/** Below this opening the leaf blocks the way. */
const BLOCKED_BELOW = 0.45;

/**
 * Doors while walking: closed at first, they open for someone walking up to them and close
 * behind them. A door moved by hand stays as it was left.
 */
export function WalkDoors({
  doors,
  elevation,
  walkerRef,
  active,
}: {
  doors: readonly Door[];
  elevation: number;
  walkerRef: RefObject<Walker | null>;
  active: boolean;
}) {
  const colliders = useRef(new Map<string, RapierCollider>());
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
    for (const d of doors) {
      const c = colliders.current.get(d.id);
      const blocked = doorValue(d.id) < BLOCKED_BELOW;
      if (c && c.isEnabled() !== blocked) c.setEnabled(blocked);
    }
    // Not from the camera: at this point of the frame it is still where the orbit controls left it.
    const near = doorInSight(doors, w, { x: -Math.sin(w.yaw), z: -Math.cos(w.yaw) });
    const hint = near ? { id: near.id, open: doorTarget(near.id) > 0 } : null;
    const old = useDoorHint.getState().near;
    if (old?.id !== hint?.id || old?.open !== hint?.open) useDoorHint.setState({ near: hint });
  });

  const box = (d: Door, [s0, s1]: readonly [number, number]) => {
    const c = doorPoint(d, (s0 + s1) / 2);
    return {
      args: [(s1 - s0) / 2, d.height / 2, 0.04] as [number, number, number],
      position: [c.x, elevation + d.height / 2, c.y] as [number, number, number],
      rotation: [0, Math.atan2(-d.dir.y, d.dir.x), 0] as [number, number, number],
    };
  };
  return (
    <RigidBody type="fixed" colliders={false}>
      {doors.map((d) => (
        <CuboidCollider
          key={d.id}
          ref={(c) => {
            if (c) colliders.current.set(d.id, c);
            else colliders.current.delete(d.id);
          }}
          {...box(d, d.gap)}
        />
      ))}
      {doors.map((d) => d.fixed && <CuboidCollider key={`${d.id}-cam`} {...box(d, d.fixed)} />)}
    </RigidBody>
  );
}
