import type { Collider, KinematicCharacterController } from "@dimforge/rapier3d-compat";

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

/** Configures a character controller the way the walk mode uses it. */
export function configureController(controller: KinematicCharacterController) {
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.enableSnapToGround(0.1);
  controller.enableAutostep(0.12, 0.2, false);
  controller.setMaxSlopeClimbAngle((45 * Math.PI) / 180);
  return controller;
}
