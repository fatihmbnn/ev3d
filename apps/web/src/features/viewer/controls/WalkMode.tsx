import { wallColliderBoxes, type Floor, type WalkObstacle } from "@ev3d/plan-core";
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
import { loadCatalog } from "@/features/furniture/catalog";
import { walkingObstacles } from "@/features/furniture/obstacles";
import { loadPlanModel, type LoadedModel, type ModelInfo } from "@/features/model/sceneModel";
import { isTouchDevice, useViewerStore, type WalkSpawn } from "@/store/viewerStore";
import { doorValue, listDoors, type Walker } from "../house/doors";
import { toggleNearDoor } from "./doorToggle";
import { WalkDoors } from "./WalkDoors";
import {
  CAPSULE_CENTER,
  CAPSULE_HALF_HEIGHT,
  configureController,
  easeHeight,
  easeVelocity,
  EYE_OFFSET,
  headBob,
  moveDelta,
  PLAYER,
  stridePhase,
  walkFrame,
} from "./playerPhysics";
import {
  addLook,
  consumeLook,
  inputAxes,
  lockPointer,
  LookFilter,
  MAX_PITCH,
  MOUSE_EASE,
  MOUSE_SENSITIVITY,
  resetWalkInput,
  TOUCH_EASE,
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
  // Nothing is moved while walking, so the furniture is read once.
  const [furniture, setFurniture] = useState<WalkObstacle[]>([]);
  useEffect(() => {
    let live = true;
    loadCatalog()
      .then(() => live && setFurniture(walkingObstacles(floor)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [floor]);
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
        {furniture.map(({ id, box }) => (
          <CuboidCollider
            key={id}
            args={[box.halfExtents.x, box.halfExtents.y, box.halfExtents.z]}
            position={[box.center.x, box.center.y + floor.elevation, box.center.z]}
            rotation={[0, box.rotationY, 0]}
          />
        ))}
        {mesh && <TrimeshCollider args={[mesh.vertices, mesh.indices]} />}
      </RigidBody>
      <WalkDoors doors={doors} elevation={floor.elevation} walkerRef={walkerRef} active={active} />
      <Player
        spawn={spawn}
        elevation={floor.elevation}
        flat={!model}
        active={active}
        walkerRef={walkerRef}
      />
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
  flat,
  active,
  walkerRef,
}: {
  spawn: WalkSpawn;
  elevation: number;
  /** A drawn house has one level floor; an imported model may have steps and slopes. */
  flat: boolean;
  active: boolean;
  /** Position and speed for the doors. */
  walkerRef: RefObject<Walker | null>;
}) {
  const body = useRef<RapierRigidBody>(null);
  const collider = useRef<RapierCollider>(null);
  const { world } = useRapier();
  const camera = useThree((s) => s.camera);
  const look = useRef({ yaw: spawn.yaw, pitch: 0 });
  const vertical = useRef({ vy: 0, flat });
  const position = useRef({ x: spawn.x, y: elevation + CAPSULE_CENTER + PLAYER.skin, z: spawn.z });
  const height = useRef(elevation + CAPSULE_CENTER + PLAYER.skin);
  const velocity = useRef({ x: 0, z: 0 });
  const gait = useRef({ phase: 0, amount: 0 });
  const frames = useRef(0);

  // Created in an effect (not useMemo) so StrictMode's mount/unmount/mount gets a live one.
  const controller = useRef<KinematicCharacterController | null>(null);
  useEffect(() => {
    const c = configureController(world.createCharacterController(PLAYER.skin), flat);
    controller.current = c;
    return () => {
      controller.current = null;
      world.removeCharacterController(c);
    };
  }, [world, flat]);

  // Keyboard, pointer-lock mouse look and ESC.
  useEffect(() => {
    resetWalkInput();
    const canvas = useViewerStore.getState().canvas;
    let locked = false;
    const filter = new LookFilter();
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
      if (document.pointerLockElement !== canvas) return;
      if (filter.accept(e.movementX, e.movementY, e.timeStamp))
        addLook(e.movementX, e.movementY, MOUSE_SENSITIVITY);
    };
    const lockChange = () => {
      if (document.pointerLockElement === canvas) locked = true;
      else if (locked) useViewerStore.getState().setMode("orbit"); // ESC released the lock
    };
    const click = () => {
      if (isTouchDevice()) return;
      if (document.pointerLockElement === canvas) toggleNearDoor();
      else if (canvas) lockPointer(canvas);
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
        const p = position.current;
        return body.current ? { x: p.x, y: p.y, z: p.z, yaw: look.current.yaw } : null;
      },
      teleport: (x, z, yaw) => {
        position.current = { x, y: elevation + CAPSULE_CENTER + PLAYER.skin, z };
        body.current?.setTranslation(position.current, true);
        world.propagateModifiedBodyPositionsToColliders();
        velocity.current = { x: 0, z: 0 };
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
  }, [elevation, world]);

  const calm = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const touch = useMemo(() => isTouchDevice(), []);
  useFrame((_, delta) => {
    const b = body.current;
    const col = collider.current;
    const ctrl = controller.current;
    if (!b || !col || !ctrl || !active) {
      // Moving the mouse while the camera flies in must not turn the view on arrival.
      consumeLook();
      return;
    }
    frames.current++;
    const dt = Math.min(delta, 0.05);
    const l = consumeLook(1 - Math.exp(-dt / (touch ? TOUCH_EASE : MOUSE_EASE)));
    look.current.yaw += l.yaw;
    look.current.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, look.current.pitch + l.pitch));
    const axes = inputAxes(walkInput.keys, walkInput.joyForward, walkInput.joyRight);
    // The wanted speed, not the achieved one: a closed door in the way must still open.
    const yaw = look.current.yaw;
    const want = moveDelta(axes, yaw, 1);
    const v = easeVelocity(velocity.current, want, dt);
    const p = position.current;
    const m = walkFrame(world, ctrl, b, col, p, { x: v.x * dt, z: v.z * dt }, vertical.current, dt);
    walkerRef.current = { x: p.x, z: p.z, vx: want.x, vz: want.z, yaw };

    // Speed lost at a wall is gone; walking on from there starts gently again.
    const moved = Math.hypot(m.x, m.z);
    const speed = moved / Math.max(dt, 1e-3);
    const blocked = speed < Math.hypot(v.x, v.z) * 0.7;
    velocity.current = blocked ? { x: m.x / dt, z: m.z / dt } : v;

    const g = gait.current;
    const ease = 1 - Math.exp(-dt / 0.15);
    g.amount += ((calm ? 0 : Math.min(speed / PLAYER.walkSpeed, 1.6)) - g.amount) * ease;
    g.phase = stridePhase(g.phase, moved, speed);
    const run = Math.max(0, (speed - PLAYER.walkSpeed) / (PLAYER.runSpeed - PLAYER.walkSpeed));
    walkInput.sprint += ((calm ? 0 : Math.min(run, 1)) - walkInput.sprint) * ease;
    height.current = flat ? p.y : easeHeight(height.current, p.y, dt);
    const bob = headBob(g.phase, g.amount);
    camera.position.set(
      p.x + Math.cos(yaw) * bob.side,
      height.current + EYE_OFFSET + bob.up,
      p.z - Math.sin(yaw) * bob.side,
    );
    camera.rotation.set(look.current.pitch, yaw, bob.roll, "YXZ");
  });

  return (
    <RigidBody
      ref={body}
      type="kinematicPosition"
      colliders={false}
      position={[spawn.x, elevation + CAPSULE_CENTER + PLAYER.skin, spawn.z]}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider ref={collider} args={[CAPSULE_HALF_HEIGHT, PLAYER.radius]} />
    </RigidBody>
  );
}
