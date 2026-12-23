import { beforeEach, describe, expect, it } from "vitest";
import {
  addLook,
  consumeLook,
  inputAxes,
  joystickAxes,
  LookFilter,
  resetWalkInput,
} from "./walkInput";

describe("inputAxes", () => {
  it("maps WASD and arrows", () => {
    expect(inputAxes(new Set(["KeyW"]))).toEqual({ forward: 1, right: 0, run: false });
    expect(inputAxes(new Set(["ArrowDown", "KeyA"]))).toEqual({
      forward: -1,
      right: -1,
      run: false,
    });
    expect(inputAxes(new Set(["KeyW", "KeyS"])).forward).toBe(0);
    expect(inputAxes(new Set(["KeyD", "ShiftLeft"]))).toEqual({ forward: 0, right: 1, run: true });
  });

  it("adds the joystick and clamps", () => {
    expect(inputAxes(new Set(["KeyW"]), 0.8, 0.3)).toEqual({ forward: 1, right: 0.3, run: false });
  });
});

describe("joystickAxes", () => {
  it("pushing up walks forward, right strafes right", () => {
    expect(joystickAxes({ x: 0, y: 1 }, 1)).toEqual({ forward: 1, right: 0 });
    expect(joystickAxes({ x: 1, y: 0 }, 0.5)).toEqual({ forward: 0, right: 0.5 });
    expect(joystickAxes({ x: 0, y: 0 }, 1)).toEqual({ forward: 0, right: 0 });
  });
});

describe("look accumulation", () => {
  beforeEach(resetWalkInput);

  it("moving the mouse right turns right (yaw decreases) and is consumed once", () => {
    addLook(100, -50, 0.01);
    expect(consumeLook()).toEqual({ yaw: -1, pitch: 0.5 });
    expect(consumeLook()).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe("LookFilter", () => {
  /** Accepted events of a run with 8 ms between them. */
  const run = (moves: [number, number][]) => {
    const f = new LookFilter();
    return moves.map(([x, y], i) => f.accept(x, y, i * 8));
  };

  it("drops a single huge jump and goes on with the movement", () => {
    expect(run([[6, 0], [7, 1], [-640, 3], [7, 0], [8, 0]])).toEqual([true, true, false, true, true]); // prettier-ignore
    expect(run([[6, 0], [900, 0], [6, 0]])).toEqual([true, false, true]); // prettier-ignore
  });

  it("drops a huge first event after locking", () => {
    expect(run([[480, 200], [3, 0]])).toEqual([false, true]); // prettier-ignore
  });

  it("keeps a fast flick of the hand", () => {
    expect(run([[15, 0], [60, 5], [180, 10], [400, 20], [350, 10], [90, 0]])).toEqual(Array(6).fill(true)); // prettier-ignore
  });
});
