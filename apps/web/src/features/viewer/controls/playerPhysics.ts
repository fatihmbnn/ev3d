import type {
  Collider,
  KinematicCharacterController,
  RigidBody,
  World,
} from "@dimforge/rapier3d-compat";

/** Player capsule and movement tuning (meters, seconds). */
export const PLAYER = {
  radius: 0.25,
  height: 1.8,
  eyeHeight: 1.65,
  walkSpeed: 1.6,
  runSpeed: 3.2,
  gravity: 9.81,
  /** Gap the character controller keeps from obstacles. */
  skin: 0.02,
} as const;

/** Half height of the capsule's cylinder part. */
export const CAPSULE_HALF_HEIGHT = (PLAYER.height - 2 * PLAYER.radius) / 2;
/** Height of the capsule center above the feet. */
export const CAPSULE_CENTER = PLAYER.height / 2;
/** Camera height above the capsule center. */
export const EYE_OFFSET = PLAYER.eyeHeight - CAPSULE_CENTER;

export interface MoveInput {
  /** −1 … 1, positive = forward. */
  forward: number;
  /** −1 … 1, positive = right. */
  right: number;
  run?: boolean;
}

/**
 * Horizontal displacement for one frame. Yaw follows three.js: the camera looks down −Z at
 * yaw 0 and turning left increases yaw.
 */
export function moveDelta(input: MoveInput, yaw: number, dt: number): { x: number; z: number } {
  let f = input.forward;
  let r = input.right;
  const len = Math.hypot(f, r);
  if (len > 1) {
    f /= len;
    r /= len;
  }
  const speed = input.run ? PLAYER.runSpeed : PLAYER.walkSpeed;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // forward = (−sin, −cos), right = (cos, −sin) on the XZ plane.
  return {
    x: (-sin * f + cos * r) * speed * dt,
    z: (-cos * f - sin * r) * speed * dt,
  };
}

/** Rotation quaternion about +Y. */
export const yQuat = (theta: number) => ({
  x: 0,
  y: Math.sin(theta / 2),
  z: 0,
  w: Math.cos(theta / 2),
});

export interface CharacterState {
  /** Vertical speed in m/s (negative = falling). */
  vy: number;
}

/** What the walk mode moves around: on a level floor or in an imported model. */
export interface WalkBody {
  /** The floor is level everywhere, so the height never changes. */
  level: boolean;
  /** Middle of the body. */
  position: { readonly x: number; readonly y: number; readonly z: number };
  /** Moves by a horizontal step as far as obstacles allow; returns the step made. */
  move: (step: { x: number; z: number }, dt: number) => { x: number; z: number };
  /** Puts the body somewhere else on the floor. */
  place: (x: number, z: number) => void;
}

/**
 * Moves the character collider by the desired horizontal delta plus gravity, sliding along
 * obstacles. Returns the obstacle-limited movement to apply to the body.
 */
export function stepCharacter(
  controller: KinematicCharacterController,
  collider: Collider,
  horizontal: { x: number; z: number },
  state: CharacterState,
  dt: number,
): { x: number; y: number; z: number } {
  state.vy = Math.max(state.vy - PLAYER.gravity * dt, -20);
  controller.computeColliderMovement(collider, {
    x: horizontal.x,
    y: state.vy * dt,
    z: horizontal.z,
  });
  const m = controller.computedMovement();
  if (controller.computedGrounded()) state.vy = 0;
  return { x: m.x, y: m.y, z: m.z };
}

/**
 * One frame of walking. The position is ours, not the physics clock's: the body follows at once,
 * so the camera moves evenly on screens faster than the 60 Hz physics steps.
 */
export function walkFrame(
  world: Pick<World, "propagateModifiedBodyPositionsToColliders">,
  controller: KinematicCharacterController,
  body: RigidBody,
  collider: Collider,
  position: { x: number; y: number; z: number },
  horizontal: { x: number; z: number },
  state: CharacterState,
  dt: number,
): { x: number; y: number; z: number } {
  const m = stepCharacter(controller, collider, horizontal, state, dt);
  position.x += m.x;
  position.y += m.y;
  position.z += m.z;
  body.setTranslation(position, true);
  world.propagateModifiedBodyPositionsToColliders();
  return m;
}

/** Seconds to get going and to stop (time constants). */
const SPEED_UP = 0.1;
const SLOW_DOWN = 0.07;

/** Eases the velocity towards the wanted one; the result does not depend on the frame rate. */
export function easeVelocity(
  v: { x: number; z: number },
  want: { x: number; z: number },
  dt: number,
): { x: number; z: number } {
  const slower = Math.hypot(want.x, want.z) < Math.hypot(v.x, v.z);
  const k = 1 - Math.exp(-dt / (slower ? SLOW_DOWN : SPEED_UP));
  const next = { x: v.x + (want.x - v.x) * k, z: v.z + (want.z - v.z) * k };
  return Math.hypot(next.x, next.z) < 0.005 && !want.x && !want.z ? { x: 0, z: 0 } : next;
}

/** Metres covered by a left and a right step. */
const STRIDE = 1.45;

/** Phase of the walk after covering `metres`; longer strides while running. */
export const stridePhase = (phase: number, metres: number, speed: number) =>
  (phase + (metres / (STRIDE * (speed > 2.2 ? 1.35 : 1))) * 2 * Math.PI) % (4 * Math.PI);

/** Movement of the head while walking (metres; roll in radians). `amount` 0 = standing. */
export function headBob(phase: number, amount: number) {
  return {
    // Two footfalls per stride, one swing from side to side.
    up: -Math.cos(2 * phase) * 0.014 * amount,
    side: Math.sin(phase) * 0.011 * amount,
    roll: -Math.sin(phase) * 0.0022 * amount,
  };
}

/** Seconds the eyes take to follow a step or a slope in an imported model. */
const STEP_EASE = 0.08;

/** Eye height above uneven ground: steps are climbed smoothly, falls and teleports followed at once. */
export const easeHeight = (eye: number, body: number, dt: number) =>
  Math.abs(body - eye) > 0.5 ? body : eye + (body - eye) * (1 - Math.exp(-dt / STEP_EASE));

/** Configures a character controller the way the walk mode uses it. */
export function configureController(controller: KinematicCharacterController) {
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.enableSnapToGround(0.1);
  controller.enableAutostep(0.12, 0.2, false);
  controller.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
  return controller;
}
