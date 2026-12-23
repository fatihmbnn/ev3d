import type { Floor } from "@ev3d/plan-core";
import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Vector3, type PerspectiveCamera } from "three";
import { occupiedPlaces } from "@/features/furniture/obstacles";
import { useViewerStore, type ViewMode } from "@/store/viewerStore";
import {
  cameraPose,
  EYE_HEIGHT,
  MODE_FOV,
  topViewDistance,
  walkSpawn,
  type CameraPose,
} from "../cameraPresets";
import { listDoors, moveDoor } from "../house/doors";
import { walkInput } from "./walkInput";

const { ACTION } = CameraControlsImpl;
/** Degrees the lens opens while running. */
const SPRINT_FOV = 5;

interface CameraRigProps {
  floor: Floor;
  initialPose: CameraPose;
  span: number;
}

function configure(c: CameraControlsImpl, mode: ViewMode, span: number) {
  c.enabled = mode !== "walk";
  c.maxDistance = mode === "top" ? span * 20 : span * 4;
  c.minDistance = mode === "walk" ? 0 : 0.5;
  if (mode === "top") {
    // Straight down with north up: lock polar and azimuth, left button pans.
    c.minPolarAngle = 0;
    c.maxPolarAngle = 0;
    c.minAzimuthAngle = 0;
    c.maxAzimuthAngle = 0;
    c.mouseButtons.left = ACTION.TRUCK;
    c.touches.one = ACTION.TOUCH_TRUCK;
  } else {
    c.minPolarAngle = mode === "walk" ? 0 : 0.05;
    c.maxPolarAngle = mode === "walk" ? Math.PI : Math.PI / 2 - 0.05;
    c.minAzimuthAngle = -Infinity;
    c.maxAzimuthAngle = Infinity;
    c.mouseButtons.left = ACTION.ROTATE;
    c.touches.one = ACTION.TOUCH_ROTATE;
  }
}

/**
 * Owns the camera outside walk mode and animates between modes: orbit (maket), top-down
 * (kuşbakışı) and the hand-over to the first-person player.
 */
export function CameraRig({ floor, initialPose, span }: CameraRigProps) {
  const ref = useRef<CameraControlsImpl>(null);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const three = useThree((s) => s.get);
  const mode = useViewerStore((s) => s.mode);
  const prevMode = useRef<ViewMode | null>(null);
  /** Eye position the entry transition into walk mode is heading for. */
  const walkTarget = useRef<Vector3 | null>(null);

  useEffect(() => {
    const store = useViewerStore.getState();
    store.setRig({ three, controls: () => ref.current });
    // A finished drag or zoom is a view worth saving.
    const c = ref.current;
    const onEnd = () => {
      if (useViewerStore.getState().mode !== "walk") useViewerStore.getState().bumpView();
    };
    c?.addEventListener("rest", onEnd);
    return () => {
      c?.removeEventListener("rest", onEnd);
      useViewerStore.getState().setRig(null);
    };
  }, [three]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__ev3dRig = { camera, controls: () => ref.current, store: useViewerStore, three };
    return () => {
      delete w.__ev3dRig;
    };
  }, [camera, three]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const prev = prevMode.current;
    prevMode.current = mode;

    if (prev === null) {
      // First mount: jump to the initial pose without animation. If a mode was picked before
      // the canvas was ready, carry on and animate into it.
      configure(c, "orbit", span);
      void c.setLookAt(...initialPose.position, ...initialPose.target, false);
      if (mode === "orbit") return;
    }
    // Re-run for another dependency (canvas resize, StrictMode): keep the user's view. Only the
    // top view depends on the aspect ratio, so it alone is refitted.
    if (prev === mode && mode !== "top") return;
    if (prev === "walk") {
      // The player moved the camera; sync the controls before animating away.
      const dir = camera.getWorldDirection(new Vector3());
      const look = camera.position.clone().add(dir.multiplyScalar(2));
      void c.setLookAt(...camera.position.toArray(), ...look.toArray(), false);
    }
    configure(c, mode, span);

    // Walking starts with the doors shut. They close while the camera flies in, so that no leaf
    // swings past the eyes on arrival; the maket shows them as drawn again.
    if (mode === "walk" || prev === "walk")
      for (const d of listDoors(floor)) moveDoor(d.id, mode === "walk" ? 0 : 1);

    if (mode === "orbit") {
      const pose = cameraPose(floor, "maket-kd");
      void c.setLookAt(...pose.position, ...pose.target, true);
    } else if (mode === "top") {
      const pose = cameraPose(floor, "kusbakisi");
      const d = topViewDistance(floor, MODE_FOV.top, size.width / Math.max(size.height, 1));
      const [x, , z] = pose.target;
      void c.setLookAt(x, d, z + 0.001, x, 0, z, true);
    } else {
      const target = c.getTarget(new Vector3());
      const dir = camera.getWorldDirection(new Vector3());
      const store = useViewerStore.getState();
      // A tour has its own starting point.
      const spawn =
        store.show === "tour" && store.spawn
          ? store.spawn
          : walkSpawn(
              floor,
              { x: target.x, z: target.z },
              { x: dir.x, z: dir.z },
              occupiedPlaces(floor, 0.6),
            );
      store.setSpawn(spawn);
      const ahead = { x: spawn.x - Math.sin(spawn.yaw), z: spawn.z - Math.cos(spawn.yaw) };
      walkTarget.current = new Vector3(spawn.x, EYE_HEIGHT, spawn.z);
      void c.setLookAt(spawn.x, EYE_HEIGHT, spawn.z, ahead.x, EYE_HEIGHT, ahead.z, true);
    }
    invalidate();
  }, [mode, floor, span, initialPose, camera, size, invalidate]);

  // Photo mode freezes the camera (a moved camera would restart the path tracer); a show
  // drives it itself.
  const photo = useViewerStore((s) => s.photo || s.show !== null);
  useEffect(() => {
    const c = ref.current;
    if (c) c.enabled = !photo && mode !== "walk";
  }, [photo, mode]);

  // Ease the lens between modes and keep the near plane proportional to the distance.
  useFrame((state, dt) => {
    const c = ref.current;
    if (!c) return;
    const cam = state.camera as PerspectiveCamera;
    // Hand over to the player once the camera is close to the eye point; waiting for
    // camera-controls' "rest" would include a long damping tail.
    if (
      mode === "walk" &&
      walkTarget.current &&
      cam.position.distanceTo(walkTarget.current) < 0.08
    ) {
      walkTarget.current = null;
      useViewerStore.getState().setWalkReady(true);
    }
    if (mode !== "walk") walkTarget.current = null;
    const target = MODE_FOV[mode] + (mode === "walk" ? walkInput.sprint * SPRINT_FOV : 0);
    let changed = false;
    if (Math.abs(cam.fov - target) > 0.01) {
      cam.fov += (target - cam.fov) * Math.min(1, dt * 5);
      changed = true;
    }
    const near = mode === "walk" ? 0.05 : Math.min(Math.max(c.distance * 0.05, 0.05), 10);
    if (Math.abs(cam.near - near) > 1e-4) {
      cam.near = near;
      changed = true;
    }
    if (changed) {
      cam.updateProjectionMatrix();
      invalidate();
    }
  });

  return <CameraControls ref={ref} makeDefault smoothTime={0.25} />;
}
