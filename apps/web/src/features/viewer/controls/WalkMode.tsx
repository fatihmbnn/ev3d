import {
  slideBoxes,
  slideCircle,
  wallColliderBoxes,
  type ColliderBox,
  type Floor,
  type SlideBox,
  type WalkObstacle,
} from "@ev3d/plan-core";
import { useFrame, useThree } from "@react-three/fiber";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { loadCatalog } from "@/features/furniture/catalog";
import { walkingObstacles } from "@/features/furniture/obstacles";
import type { ModelInfo } from "@/features/model/sceneModel";
import { isTouchDevice, useViewerStore, type WalkSpawn } from "@/store/viewerStore";
import { doorBox, doorValue, listDoors, type Door, type Walker } from "../house/doors";
import { toggleNearDoor } from "./doorToggle";
import { BLOCKED_BELOW, WalkDoors } from "./WalkDoors";
import {
  CAPSULE_CENTER,
  easeHeight,
  easeVelocity,
  EYE_OFFSET,
  headBob,
  moveDelta,
  PLAYER,
  stridePhase,
  type WalkBody,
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

/** Lower things are stepped on, not bumped into. */
const STEP = 0.12;
/** Metres per second a body is moved out of something that closed on it. */
const LET_OUT = 1.2;

/** Only 3D model plans have uneven floors and need the physics engine. */
const ModelBody = lazy(() => import("./ModelBody"));

interface WalkModeProps {
  floor: Floor;
  spawn: WalkSpawn;
  /** Player drives the camera only once the entry transition has finished. */
  active: boolean;
  /** 3D model plans collide with the model's own triangles instead of generated walls. */
  model?: ModelInfo;
}

/** First-person walking: a round body that slides along walls, furniture and closed doors. */
export default function WalkMode({ floor, spawn, active, model }: WalkModeProps) {
  const walls = useMemo(() => wallColliderBoxes(floor.walls, floor.openings), [floor]);
  const doors = useMemo(() => (model ? [] : listDoors(floor)), [floor, model]);
  const walkerRef = useRef<Walker | null>(null);
  const bodyRef = useRef<WalkBody | null>(null);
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
  const boxes = useMemo(() => [...walls, ...furniture.map((f) => f.box)], [walls, furniture]);
  return (
    <>
      {model ? (
        <Suspense fallback={null}>
          <ModelBody
            model={model}
            boxes={boxes}
            elevation={floor.elevation}
            spawn={spawn}
            bodyRef={bodyRef}
          />
        </Suspense>
      ) : (
        <LevelBody
          boxes={boxes}
          doors={doors}
          elevation={floor.elevation}
          spawn={spawn}
          bodyRef={bodyRef}
        />
      )}
      <WalkDoors doors={doors} walkerRef={walkerRef} active={active} />
      <Player spawn={spawn} active={active} bodyRef={bodyRef} walkerRef={walkerRef} />
    </>
  );
}

/**
 * The body on the level floor of a drawn house. Its height never changes, so sliding along the
 * footprints is all there is to work out, and that is even in every frame (see slideCircle).
 */
function LevelBody({
  boxes,
  doors,
  elevation,
  spawn,
  bodyRef,
}: {
  boxes: readonly ColliderBox[];
  doors: readonly Door[];
  elevation: number;
  spawn: WalkSpawn;
  bodyRef: RefObject<WalkBody | null>;
}) {
  const still = useMemo(() => {
    const glass = doors.flatMap((d) => (d.fixed ? [doorBox(d, d.fixed)] : []));
    return slideBoxes([...boxes, ...glass], { step: STEP, height: PLAYER.height });
  }, [boxes, doors]);
  const leaves = useMemo(
    () =>
      doors.map((d) => ({
        id: d.id,
        boxes: slideBoxes([doorBox(d, d.gap)], { step: STEP, height: PLAYER.height }),
      })),
    [doors],
  );
  const inTheWay = useRef<() => SlideBox[]>(() => []);
  useEffect(() => {
    inTheWay.current = () => [
      ...still,
      ...leaves.flatMap((l) => (doorValue(l.id) < BLOCKED_BELOW ? l.boxes : [])),
    ];
  }, [still, leaves]);
  useEffect(() => {
    const position = { x: spawn.x, y: elevation + CAPSULE_CENTER + PLAYER.skin, z: spawn.z };
    bodyRef.current = {
      level: true,
      position,
      move: (d, dt) => {
        const from = { x: position.x, y: position.z };
        const to = slideCircle(
          from,
          { x: d.x, y: d.z },
          PLAYER.radius + PLAYER.skin,
          inTheWay.current(),
          LET_OUT * dt,
        );
        position.x = to.x;
        position.z = to.y;
        return { x: to.x - from.x, z: to.y - from.y };
      },
      place: (x, z) => {
        position.x = x;
        position.z = z;
      },
    };
    return () => {
      bodyRef.current = null;
    };
  }, [spawn, elevation, bodyRef]);
  return null;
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
  active,
  bodyRef,
  walkerRef,
}: {
  spawn: WalkSpawn;
  active: boolean;
  bodyRef: RefObject<WalkBody | null>;
  /** Position and speed for the doors. */
  walkerRef: RefObject<Walker | null>;
}) {
  const camera = useThree((s) => s.camera);
  const look = useRef({ yaw: spawn.yaw, pitch: 0 });
  /** Height the eyes follow; null until the first step. */
  const height = useRef<number | null>(null);
  const velocity = useRef({ x: 0, z: 0 });
  const gait = useRef({ phase: 0, amount: 0 });
  const frames = useRef(0);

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
        const p = bodyRef.current?.position;
        return p ? { x: p.x, y: p.y, z: p.z, yaw: look.current.yaw } : null;
      },
      teleport: (x, z, yaw) => {
        bodyRef.current?.place(x, z);
        velocity.current = { x: 0, z: 0 };
        look.current = { yaw, pitch: 0 };
      },
      input: walkInput,
      door: doorValue,
      frames: () => frames.current,
    };
    return () => {
      delete window.__ev3d;
    };
  }, [bodyRef]);

  const calm = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const touch = useMemo(() => isTouchDevice(), []);
  useFrame((_, delta) => {
    const body = bodyRef.current;
    if (!body || !active) {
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
    const p = body.position;
    const m = body.move({ x: v.x * dt, z: v.z * dt }, dt);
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
    height.current = body.level ? p.y : easeHeight(height.current ?? p.y, p.y, dt);
    const bob = headBob(g.phase, g.amount);
    camera.position.set(
      p.x + Math.cos(yaw) * bob.side,
      height.current + EYE_OFFSET + bob.up,
      p.z - Math.sin(yaw) * bob.side,
    );
    camera.rotation.set(look.current.pitch, yaw, bob.roll, "YXZ");
  });

  return null;
}
