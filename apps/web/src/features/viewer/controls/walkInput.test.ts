import { beforeEach, describe, expect, it } from "vitest";
import { addLook, consumeLook, inputAxes, joystickAxes, resetWalkInput } from "./walkInput";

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
