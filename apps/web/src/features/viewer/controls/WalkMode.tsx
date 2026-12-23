import { wallColliderBoxes, type Floor } from "@ev3d/plan-core";
import { useFrame, useThree } from "@react-three/fiber";
import {
  CapsuleCollider,
  CuboidCollider,
  Physics,
  RigidBody,
  TrimeshCollider,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from "@react-three/rapier";
import type { KinematicCharacterController } from "@dimforge/rapier3d-compat";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { loadPlanModel, type LoadedModel, type ModelInfo } from "@/features/model/sceneModel";
import { isTouchDevice, useViewerStore, type WalkSpawn } from "@/store/viewerStore";
import { doorValue, listDoors, type Walker } from "../house/doors";
import { toggleNearDoor } from "./doorToggle";
import { WalkDoors } from "./WalkDoors";
import {
  CAPSULE_CENTER,
  CAPSULE_HALF_HEIGHT,
  configureController,
  EYE_OFFSET,
  moveDelta,
  PLAYER,
  stepCharacter,
} from "./playerPhysics";
import {
  addLook,
  consumeLook,
  inputAxes,
  MAX_PITCH,
  MOUSE_SENSITIVITY,
  resetWalkInput,
  walkInput,
} from "./walkInput";

interface WalkModeProps {
  floor: Floor;
  spawn: WalkSpawn;
  /** Player drives the camera only once the entry transition has finished. */
  active: boolean;
  /** 3D model plans collide with the model's own triangles instead of generated walls. */
  model?: ModelInfo;
}

/** First-person walking: Rapier world with box colliders for the walls and a capsule player. */
export default function WalkMode({ floor, spawn, active, model }: WalkModeProps) {
  const boxes = useMemo(() => wallColliderBoxes(floor.walls, floor.openings), [floor]);
  const doors = useMemo(() => (model ? [] : listDoors(floor)), [floor, model]);
  const walkerRef = useRef<Walker | null>(null);
  const [mesh, setMesh] = useState<LoadedModel["collider"] | null>(null);
  useEffect(() => {
    if (!model) return;
    let live = true;
    void loadPlanModel(model).then((m) => live && setMesh(m.collider));
    return () => {
      live = false;
    };
  }, [model]);
  return (
    <Physics gravity={[0, -PLAYER.gravity, 0]} timeStep={1 / 60}>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[200, 0.05, 200]} position={[0, floor.elevation - 0.05, 0]} />
        {boxes.map((b, i) => (
          <CuboidCollider
            key={i}
            args={[b.halfExtents.x, b.halfExtents.y, b.halfExtents.z]}
            position={[b.center.x, b.center.y + floor.elevation, b.center.z]}
            rotation={[0, b.rotationY, 0]}
          />
        ))}
        {mesh && <TrimeshCollider args={[mesh.vertices, mesh.indices]} />}
      </RigidBody>
      <WalkDoors doors={doors} elevation={floor.elevation} walkerRef={walkerRef} active={active} />
      <Player spawn={spawn} elevation={floor.elevation} active={active} walkerRef={walkerRef} />
    </Physics>
  );
}

declare global {
  interface Window {
    /** Dev-only hooks for E2E tests. */
    __ev3d?: {
      player: () => { x: number; y: number; z: number; yaw: number } | null;
      teleport: (x: number, z: number, yaw: number) => void;
      input: typeof walkInput;
      door: (id: string) => number;
      frames: () => number;
    };
  }
}

function Player({
  spawn,
  elevation,
  active,
  walkerRef,
}: {
  spawn: WalkSpawn;
  elevation: number;
  active: boolean;
  /** Position and speed for the doors. */
  walkerRef: RefObject<Walker | null>;
}) {
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const { world } = useRapier();
  const camera = useThree((s) => s.camera);
  const look = useRef({ yaw: spawn.yaw, pitch: 0 });
  const vertical = useRef({ vy: 0 });
  const frames = useRef(0);

  // Created in an effect (not useMemo) so StrictMode's mount/unmount/mount gets a live one.
  const controller = useRef<KinematicCharacterController | null>(null);
  useEffect(() => {
    const c = configureController(world.createCharacterController(PLAYER.skin));
    controller.current = c;
    return () => {
      controller.current = null;
      world.removeCharacterController(c);
    };
  }, [world]);

  // Keyboard, pointer-lock mouse look and ESC.
  useEffect(() => {
    resetWalkInput();
    const canvas = useViewerStore.getState().canvas;
    let locked = false;
    const down = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        useViewerStore.getState().setMode("orbit");
        return;
      }
      if (e.code === "KeyE" && !e.repeat) toggleNearDoor();
      walkInput.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => walkInput.keys.delete(e.code);
    const move = (e: MouseEvent) => {
      if (document.pointerLockElement === canvas) {
        addLook(e.movementX, e.movementY, MOUSE_SENSITIVITY);
      }
    };
    const lockChange = () => {
      if (document.pointerLockElement === canvas) locked = true;
      else if (locked) useViewerStore.getState().setMode("orbit"); // ESC released the lock
    };
    const click = () => {
      if (isTouchDevice()) return;
      if (document.pointerLockElement === canvas) toggleNearDoor();
      else canvas?.requestPointerLock()?.catch?.(() => undefined);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", resetWalkInput);
    document.addEventListener("mousemove", move);
    document.addEventListener("pointerlockchange", lockChange);
    canvas?.addEventListener("click", click);
    if (document.pointerLockElement === canvas) locked = true;
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", resetWalkInput);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("pointerlockchange", lockChange);
      canvas?.removeEventListener("click", click);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      resetWalkInput();
    };
  }, []);

  // Dev hooks for E2E: read the player position and teleport.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    window.__ev3d = {
      player: () => {
        const p = body.current?.translation();
        return p ? { x: p.x, y: p.y, z: p.z, yaw: look.current.yaw } : null;
      },
      teleport: (x, z, yaw) => {
        body.current?.setTranslation({ x, y: elevation + CAPSULE_CENTER + 0.01, z }, true);
        look.current = { yaw, pitch: 0 };
        vertical.current.vy = 0;
      },
      input: walkInput,
      door: doorValue,
      frames: () => frames.current,
    };
    return () => {
      delete window.__ev3d;
    };
  }, [elevation]);

  useFrame((_, delta) => {
    const b = body.current;
    const col = collider.current;
    const ctrl = controller.current;
    if (!b || !col || !ctrl || !active) return;
    frames.current++;
    const dt = Math.min(delta, 0.05);
    const l = consumeLook();
    look.current.yaw += l.yaw;
    look.current.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, look.current.pitch + l.pitch));
    const axes = inputAxes(walkInput.keys, walkInput.joyForward, walkInput.joyRight);
    // The wanted speed, not the achieved one: a closed door in the way must still open.
    const want = moveDelta(axes, look.current.yaw, dt);
    const m = stepCharacter(ctrl, col, want, vertical.current, dt);
    const p = b.translation();
    walkerRef.current = {
      x: p.x + m.x,
      z: p.z + m.z,
      vx: want.x / Math.max(dt, 1e-3),
      vz: want.z / Math.max(dt, 1e-3),
      yaw: look.current.yaw,
    };
    b.setNextKinematicTranslation({ x: p.x + m.x, y: p.y + m.y, z: p.z + m.z });
    camera.position.set(p.x + m.x, p.y + m.y + EYE_OFFSET, p.z + m.z);
    camera.rotation.set(look.current.pitch, look.current.yaw, 0, "YXZ");
  });

  return (
    <RigidBody
      ref={body}
      type="kinematicPosition"
      colliders={false}
      position={[spawn.x, elevation + CAPSULE_CENTER + 0.01, spawn.z]}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider ref={collider} args={[CAPSULE_HALF_HEIGHT, PLAYER.radius]} />
    </RigidBody>
  );
}
