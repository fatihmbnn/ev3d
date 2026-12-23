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

/** Pixels of one mouse event that need no second look. */
const PLAIN_MOVE = 120;
/** A larger event is believed when the one before was at least this share of it. */
const BUILD_UP = 1 / 6;
/** Milliseconds after which the mouse counts as resting. */
const REST = 100;

/**
 * Browsers now and then report one huge movement while the mouse is locked (the cursor being put
 * back to the middle, the first event after locking). A hand speeds up over several events, so a
 * large one out of nowhere, or against the way the mouse was going, is left out.
 */
export class LookFilter {
  private last = { x: 0, y: 0, t: -Infinity };

  accept(dx: number, dy: number, t: number): boolean {
    const before = t - this.last.t < REST ? this.last : { x: 0, y: 0 };
    this.last = { x: dx, y: dy, t };
    const size = Math.hypot(dx, dy);
    if (size <= PLAIN_MOVE) return true;
    return before.x * dx + before.y * dy > 0 && Math.hypot(before.x, before.y) >= size * BUILD_UP;
  }
}

/**
 * Locks the mouse for looking around. Raw movement (no pointer acceleration) turns evenly;
 * where it is not offered the usual lock is used.
 */
export function lockPointer(canvas: HTMLCanvasElement): void {
  const plain = () => void canvas.requestPointerLock()?.catch?.(() => undefined);
  canvas.requestPointerLock({ unadjustedMovement: true })?.catch?.((e: unknown) => {
    if (e instanceof DOMException && e.name === "NotSupportedError") plain();
  });
}

/** Seconds the view takes to follow. A mouse reports less often than a fast screen draws. */
export const MOUSE_EASE = 0.012;
export const TOUCH_EASE = 0.045;

/** Takes a share of the waiting look movement; the rest follows in the next frames. */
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
