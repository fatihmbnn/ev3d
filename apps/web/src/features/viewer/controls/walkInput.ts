/**
 * Shared, mutable walk-mode input. Keyboard, mouse, joystick and touch-look handlers write here;
 * the player reads it every frame. Kept outside React state on purpose (60 Hz updates).
 */
export const walkInput = {
  keys: new Set<string>(),
  /** Joystick axes, −1 … 1 (forward / right). */
  joyForward: 0,
  joyRight: 0,
  /** Accumulated look deltas in radians since the last frame. */
  lookYaw: 0,
  lookPitch: 0,
  /** 0 … 1: how much the player is running; opens the lens a little. */
  sprint: 0,
};

export const MOUSE_SENSITIVITY = 0.0022;
export const TOUCH_SENSITIVITY = 0.005;
export const MAX_PITCH = (85 * Math.PI) / 180;

const FORWARD = ["KeyW", "ArrowUp"];
const BACK = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];

/** Movement axes from pressed key codes plus joystick, clamped to −1 … 1. */
export function inputAxes(
  keys: ReadonlySet<string>,
  joyForward = 0,
  joyRight = 0,
): { forward: number; right: number; run: boolean } {
  const has = (codes: string[]) => codes.some((c) => keys.has(c));
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    forward: clamp((has(FORWARD) ? 1 : 0) - (has(BACK) ? 1 : 0) + joyForward),
    right: clamp((has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0) + joyRight),
    run: keys.has("ShiftLeft") || keys.has("ShiftRight"),
  };
}

/** Adds a look delta (pixels × sensitivity); pitch is clamped by the consumer. */
export function addLook(dxPixels: number, dyPixels: number, sensitivity: number) {
  walkInput.lookYaw -= dxPixels * sensitivity;
  walkInput.lookPitch -= dyPixels * sensitivity;
}

/** Takes a share of the waiting look movement: all of it for a mouse, a part per frame for touch. */
export function consumeLook(share = 1): { yaw: number; pitch: number } {
  const out = { yaw: walkInput.lookYaw * share, pitch: walkInput.lookPitch * share };
  walkInput.lookYaw -= out.yaw;
  walkInput.lookPitch -= out.pitch;
  return out;
}

export function resetWalkInput() {
  walkInput.keys.clear();
  walkInput.joyForward = 0;
  walkInput.joyRight = 0;
  walkInput.lookYaw = 0;
  walkInput.lookPitch = 0;
  walkInput.sprint = 0;
}

/** Joystick vector (math convention, y up) → forward/right axes, scaled by force. */
export function joystickAxes(vector: { x: number; y: number }, force: number) {
  const len = Math.hypot(vector.x, vector.y);
  if (len < 1e-6) return { forward: 0, right: 0 };
  const strength = Math.min(1, force);
  return { forward: (vector.y / len) * strength, right: (vector.x / len) * strength };
}
