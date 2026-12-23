import type { Floor } from "@ev3d/plan-core";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Vector3 } from "three";
import { loadCatalog } from "@/features/furniture/catalog";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import { useViewerStore } from "@/store/viewerStore";
import { cameraPose, type CameraPose } from "../cameraPresets";
import { buildupLoading, finishShow, setBuildup, showHold, showTime } from "./buildup";
import { buildCamera, buildTimeline, type Timeline } from "./timeline";

declare global {
  interface Window {
    /** Dev-only: holds a running show at this second (screenshots, E2E). */
    __ev3dSeek?: number;
  }
}

/** Starts anyway when a model does not arrive. */
const MAX_WAIT = 6;
/** Frames with everything in the scene but hidden, so that shaders compile before the start. */
const WARMUP_FRAMES = 4;

/** Runs the build-up: waits for the models, drives the clock and the camera, then lets go. */
export function BuildupDirector({ floor }: { floor: Floor }) {
  const run = useRef<{ timeline: Timeline; final: CameraPose } | null>(null);
  const clock = useRef({ t: 0, waited: 0, warm: 0 });

  useEffect(() => {
    let alive = true;
    clock.current = { t: 0, waited: 0, warm: 0 };
    useFurnitureStore.getState().select(null);
    const { rig } = useViewerStore.getState();
    const controls = rig?.controls();
    const maket = cameraPose(floor, "maket-kd");
    // Ends in the view the user was looking at; a view from inside a room ends outside.
    const eye = controls?.getPosition(new Vector3());
    const look = controls?.getTarget(new Vector3());
    const height = floor.walls[0]?.height ?? 2.7;
    const final: CameraPose =
      eye && look && eye.y > height * 1.5
        ? { position: eye.toArray(), target: look.toArray() }
        : maket;
    void loadCatalog()
      .then((c) => c.items)
      .catch(() => [])
      .then((catalog) => {
        if (!alive) return;
        const specs = new Map(catalog.map((i) => [i.id, i]));
        const items = useFurnitureStore.getState().history.present.flatMap((item) => {
          const spec = specs.get(item.catalogId);
          if (!spec) return [];
          const { w, d } = spec.dimensions;
          return [{ item, placement: spec.placement, area: w * d * item.scale ** 2 }];
        });
        run.current = { timeline: buildTimeline(floor, items), final };
        setBuildup(run.current.timeline);
      });
    return () => {
      alive = false;
      run.current = null;
      setBuildup(null);
      void controls?.setLookAt(...final.position, ...final.target, false);
      rig?.three().invalidate();
    };
  }, [floor]);

  // Before every other frame callback: they read the clock.
  useFrame((_, delta) => {
    const r = run.current;
    if (!r) return;
    const c = clock.current;
    if (buildupLoading.models > 0 && c.waited < MAX_WAIT) c.waited += delta;
    else if (c.warm < WARMUP_FRAMES) c.warm++;
    // A long frame must not skip part of the show.
    else c.t += Math.min(delta, 0.05);
    if (import.meta.env.DEV) c.t = window.__ev3dSeek ?? c.t;
    const pose = buildCamera(Math.min(c.t / r.timeline.total, 1), r.final);
    void useViewerStore
      .getState()
      .rig?.controls()
      ?.setLookAt(...pose.position, ...pose.target, false);
    const end = r.timeline.total + showHold();
    if (c.t >= end) return finishShow();
    setBuildup(r.timeline, Math.min(c.t, r.timeline.total));
    if (c.t > 0) showTime(c.t / end);
  }, -2);
  return null;
}
