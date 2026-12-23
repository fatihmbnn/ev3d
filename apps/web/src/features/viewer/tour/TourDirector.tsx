import { TOUR_RATE, tourAt, type Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Euler, Quaternion, Vector3 } from "three";
import { useViewerStore } from "@/store/viewerStore";
import { finishShow, showTime } from "../buildup/buildup";
import { easeInOut } from "../buildup/timeline";
import { EYE_HEIGHT } from "../cameraPresets";
import { DoorKeeper, listDoors } from "../house/doors";
import { currentTour, useTourRoom } from "./tour";

/** Looks slightly down, at the rooms rather than along the ceiling. */
const PITCH = -0.07;
/** Seconds to blend from the end of the flight into the walk. */
const BLEND = 0.8;

/** Drives the camera along the planned tour and opens the doors on the way. */
export function TourDirector({ floor }: { floor: Floor }) {
  const doors = useMemo(() => listDoors(floor), [floor]);
  const keeper = useMemo(() => new DoorKeeper(doors), [doors]);
  const t = useRef(0);
  const from = useRef<{ position: Vector3; turn: Quaternion } | null>(null);

  useEffect(() => () => useTourRoom.setState({ name: null }), []);

  useFrame(({ camera }, delta) => {
    const tour = currentTour();
    if (!tour) return;
    if (!useViewerStore.getState().walkReady) return showTime(0);
    from.current ??= { position: camera.position.clone(), turn: camera.quaternion.clone() };
    // A long frame must not skip part of the way.
    t.current += Math.min(delta, 0.05);
    if (import.meta.env.DEV) t.current = window.__ev3dSeek ?? t.current;
    const p = tourAt(tour, t.current);
    const next = tourAt(tour, t.current + 1 / TOUR_RATE);
    keeper.step({
      x: p.x,
      z: p.y,
      vx: (next.x - p.x) * TOUR_RATE,
      vz: (next.y - p.y) * TOUR_RATE,
      yaw: p.yaw,
    });
    camera.position.set(p.x, floor.elevation + EYE_HEIGHT, p.y);
    camera.quaternion.setFromEuler(new Euler(PITCH, p.yaw, 0, "YXZ"));
    if (t.current < BLEND) {
      const k = 1 - easeInOut(t.current / BLEND);
      camera.position.lerp(from.current.position, k);
      camera.quaternion.slerp(from.current.turn, k);
    }
    const stop = tour.stops.findIndex((s) => t.current < s.at + 3);
    const room = floor.rooms.find((r) => r.id === tour.stops[stop]?.roomId);
    const near = room && t.current > tour.stops[stop]!.at - 1.2 ? room.name : null;
    if (useTourRoom.getState().name !== near) useTourRoom.setState({ name: near });
    if (t.current >= tour.seconds) finishShow();
    else showTime(t.current / tour.seconds);
  });
  return null;
}
