import { readFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import { normalizePlan, Plan, wallColliderBoxes } from "@ev3d/plan-core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CAPSULE_CENTER,
  CAPSULE_HALF_HEIGHT,
  configureController,
  easeHeight,
  easeVelocity,
  headBob,
  moveDelta,
  PLAYER,
  stepCharacter,
  stridePhase,
  walkFrame,
  yQuat,
} from "./playerPhysics";

const raw = JSON.parse(
  readFileSync(new URL("../../../../public/samples/daire-2-1.json", import.meta.url), "utf8"),
);
const floor = normalizePlan(Plan.parse(raw)).plan.floors[0]!;

describe("moveDelta", () => {
  it("moves along −Z when looking straight ahead", () => {
    const d = moveDelta({ forward: 1, right: 0 }, 0, 1);
    expect(d.x).toBeCloseTo(0, 9);
    expect(d.z).toBeCloseTo(-PLAYER.walkSpeed, 9);
  });

  it("strafes right along +X and turns with yaw", () => {
    expect(moveDelta({ forward: 0, right: 1 }, 0, 1).x).toBeCloseTo(PLAYER.walkSpeed, 9);
    // Yaw +90° (turned left): forward is −X.
    expect(moveDelta({ forward: 1, right: 0 }, Math.PI / 2, 1).x).toBeCloseTo(-PLAYER.walkSpeed, 9);
  });

  it("does not walk faster diagonally and runs with shift", () => {
    const d = moveDelta({ forward: 1, right: 1 }, 0, 1);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(PLAYER.walkSpeed, 9);
    const r = moveDelta({ forward: 1, right: 0, run: true }, 0, 1);
    expect(Math.hypot(r.x, r.z)).toBeCloseTo(PLAYER.runSpeed, 9);
  });
});

describe("walking through the sample house (Rapier)", () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  /** Walks from (x, z) with the given yaw for `seconds` and returns the final position. */
  function walk(x: number, z: number, yaw: number, seconds: number) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.05, 50).setTranslation(5, -0.05, 5));
    for (const b of wallColliderBoxes(floor.walls, floor.openings)) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.halfExtents.x, b.halfExtents.y, b.halfExtents.z)
          .setTranslation(b.center.x, b.center.y, b.center.z)
          .setRotation(yQuat(b.rotationY)),
      );
    }
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, CAPSULE_CENTER + 0.01, z),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, PLAYER.radius),
      body,
    );
    const controller = configureController(world.createCharacterController(PLAYER.skin));
    world.step();
    const dt = 1 / 60;
    const state = { vy: 0 };
    for (let i = 0; i < seconds / dt; i++) {
      const m = stepCharacter(
        controller,
        collider,
        moveDelta({ forward: 1, right: 0 }, yaw, dt),
        state,
        dt,
      );
      const p = body.translation();
      body.setNextKinematicTranslation({ x: p.x + m.x, y: p.y + m.y, z: p.z + m.z });
      world.step();
    }
    const p = body.translation();
    world.free();
    return p;
  }

  it("moves evenly on a 144 Hz screen and stops at furniture", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.05, 50).setTranslation(0, -0.05, 0));
    // A sofa across the way, 4 m ahead.
    world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.4, 0.45).setTranslation(0, 0.4, -4));
    const position = { x: 0, y: CAPSULE_CENTER + 0.01, z: 0 };
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, position.y, 0),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, PLAYER.radius),
      body,
    );
    const controller = configureController(world.createCharacterController(PLAYER.skin));
    world.step();
    const dt = 1 / 144;
    const state = { vy: 0 };
    const steps: number[] = [];
    let clock = 0;
    for (let t = 0; t < 4; t += dt) {
      // Physics runs at its own 60 Hz.
      for (clock += dt; clock >= 1 / 60; clock -= 1 / 60) world.step();
      const m = walkFrame(
        world,
        controller,
        body,
        collider,
        position,
        moveDelta({ forward: 1, right: 0 }, 0, dt),
        state,
        dt,
      );
      if (t > 0.1 && t < 1.8) steps.push(-m.z);
      expect(body.translation().z).toBeCloseTo(position.z, 4);
    }
    world.free();
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(PLAYER.walkSpeed * dt * 0.05);
    expect(position.z).toBeGreaterThan(-4 + 0.45 + PLAYER.radius - 0.01);
    expect(position.z).toBeLessThan(-3.1);
  });

  it("never lifts the walker on a level floor, whatever stands in the way", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.05, 50).setTranslation(0, -0.05, 0));
    // A low pouf, a box to step on and a cupboard around the start.
    for (const [x, z, h] of [
      [0, -1.2, 0.27],
      [1.2, 0, 0.1],
      [-1.2, 0, 2],
    ] as const)
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.4, h / 2, 0.4).setTranslation(x, h / 2, z));
    const y = CAPSULE_CENTER + PLAYER.skin;
    const position = { x: 0, y, z: 0 };
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, y, 0),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, PLAYER.radius),
      body,
    );
    const controller = configureController(world.createCharacterController(PLAYER.skin), true);
    world.step();
    const dt = 1 / 180;
    const state = { vy: 0, flat: true };
    let longest = 0;
    for (let i = 0; i < 12 / dt; i++) {
      const d = moveDelta({ forward: 1, right: 0 }, Math.floor(i * dt) * 1.3, dt);
      const m = walkFrame(world, controller, body, collider, position, d, state, dt);
      longest = Math.max(longest, Math.hypot(m.x, m.z));
      expect(position.y).toBe(y);
    }
    world.free();
    // No push sideways either: never further than one step per frame.
    expect(longest).toBeLessThan(PLAYER.walkSpeed * dt * 1.05);
  });

  const NORTH = 0; // −Z
  const WEST = Math.PI / 2; // −X

  it("is stopped by an interior wall", () => {
    // Kitchen (x 6.5–11, z 5–9), walking north at x = 9: wall at z = 5 has no door there.
    const p = walk(9, 6.5, NORTH, 4);
    expect(p.z).toBeGreaterThan(5 + 0.06 + PLAYER.radius - 0.01);
    expect(p.z).toBeLessThan(5.4);
  });

  it("is stopped by an exterior wall", () => {
    // Salon, walking west into the west exterior wall (inner face at x = 0.125).
    const p = walk(3, 8, WEST, 4);
    expect(p.x).toBeGreaterThan(0.125 + PLAYER.radius - 0.01);
  });

  it("cannot climb out through a window sill", () => {
    // Bedroom 1 window on the north wall at x = 2 (sill 0.9 m).
    const p = walk(2, 2, NORTH, 4);
    expect(p.z).toBeGreaterThan(0.125 + PLAYER.radius - 0.01);
  });

  it("walks through a door into the next room", () => {
    // Kitchen door at x = 7.3 on the hall wall (z = 5): ends up in the hall (z 3.6–5).
    const p = walk(7.3, 6.5, NORTH, 1.5);
    expect(p.z).toBeLessThan(5 - 0.06);
    expect(p.z).toBeGreaterThan(3.6);
  });

  it("crosses the hall through two aligned doors", () => {
    // Kitchen door (x 6.85–7.75) and bedroom 2 door (x 6.75–7.65) line up across the hall.
    const p = walk(7.3, 6.5, NORTH, 3);
    expect(p.z).toBeLessThan(3.6 - 0.06);
  });

  it("walks through the 0.8 m bathroom door", () => {
    // From the hall (z ≈ 4.3) north through the bath door at x = 5.25.
    const p = walk(5.25, 4.3, NORTH, 3);
    expect(p.z).toBeLessThan(3.6 - 0.06);
  });

  it("stays on the floor", () => {
    const p = walk(3, 7, NORTH, 1);
    expect(p.y).toBeGreaterThan(CAPSULE_CENTER - 0.05);
    expect(p.y).toBeLessThan(CAPSULE_CENTER + 0.05);
  });
});

describe("getting going and stopping", () => {
  const run = (hz: number, seconds: number, from: number, to: number) => {
    let v = { x: from, z: 0 };
    for (let i = 0; i < Math.round(seconds * hz); i++) v = easeVelocity(v, { x: to, z: 0 }, 1 / hz);
    return v.x;
  };

  it("reaches walking speed quickly but not at once, whatever the frame rate", () => {
    expect(run(60, 0.05, 0, 1.6)).toBeLessThan(0.8);
    expect(run(60, 0.4, 0, 1.6)).toBeGreaterThan(1.5);
    expect(run(144, 0.25, 0, 1.6)).toBeCloseTo(run(60, 0.25, 0, 1.6), 1);
  });

  it("comes to a full stop", () => {
    expect(run(60, 0.6, 1.6, 0)).toBe(0);
  });

  it("nods twice per stride and is still when standing", () => {
    for (const v of Object.values(headBob(1.234, 0))) expect(v).toBeCloseTo(0, 12);
    expect(headBob(0, 1).up).toBeCloseTo(headBob(Math.PI, 1).up, 9);
    expect(headBob(0, 1).up).toBeLessThan(headBob(Math.PI / 2, 1).up);
    expect(stridePhase(0, 1.45, 1.6)).toBeCloseTo(2 * Math.PI, 9);
  });
});

describe("easeHeight", () => {
  it("climbs a step over several frames and follows a fall at once", () => {
    const first = easeHeight(1, 1.12, 1 / 60);
    expect(first - 1).toBeLessThan(0.03);
    let h = 1;
    for (let i = 0; i < 30; i++) h = easeHeight(h, 1.12, 1 / 60);
    expect(h).toBeCloseTo(1.12, 2);
    expect(easeHeight(3, 1, 1 / 60)).toBe(1);
  });
});
