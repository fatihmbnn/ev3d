import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { wallColliderBoxes, type ColliderBox } from "./colliders";
import { normalizePlan } from "./normalize";
import { Plan, type Vec2 } from "./schema";
import { slideBoxes, slideCircle } from "./slide";

const R = 0.27;
const BODY = { step: 0.12, height: 1.8 };
const box = (x: number, z: number, w: number, d: number, rotationY = 0, y = 1, h = 2) =>
  ({
    center: { x, y, z },
    halfExtents: { x: w / 2, y: h / 2, z: d / 2 },
    rotationY,
  }) satisfies ColliderBox;
const flat = (...boxes: ColliderBox[]) => slideBoxes(boxes, BODY);

/** Distance of a point to a box, worked out from its corners' frame. */
function gap(p: Vec2, b: ColliderBox) {
  const c = Math.cos(b.rotationY);
  const s = Math.sin(b.rotationY);
  const [dx, dz] = [p.x - b.center.x, p.y - b.center.z];
  return Math.hypot(
    Math.max(Math.abs(dx * c - dz * s) - b.halfExtents.x, 0),
    Math.max(Math.abs(dx * s + dz * c) - b.halfExtents.z, 0),
  );
}

describe("slideBoxes", () => {
  it("leaves out what is overhead and what is stepped on", () => {
    const lintel = box(0, 0, 1, 0.2, 0, 2.4, 0.6);
    const mat = box(0, 0, 1, 1, 0, 0.02, 0.04);
    const sill = box(0, 0, 1, 0.2, 0, 0.45, 0.9);
    expect(flat(lintel, mat, sill)).toHaveLength(1);
  });
});

describe("slideCircle", () => {
  it("walks freely in the open", () => {
    const p = slideCircle({ x: 1, y: 2 }, { x: 0.3, y: -0.1 }, R, []);
    expect(p.x).toBeCloseTo(1.3, 9);
    expect(p.y).toBeCloseTo(1.9, 9);
  });

  it("slides along a wall of any direction without losing speed", () => {
    for (let k = 0; k < 24; k++) {
      const turn = k * 0.27;
      const wall = box(2, 3, 12, 0.2, turn);
      const walls = flat(wall);
      const along = { x: Math.cos(turn), y: -Math.sin(turn) };
      const out = { x: Math.sin(turn), y: Math.cos(turn) };
      let p = {
        x: 2 - 4 * along.x + (0.1 + R) * out.x,
        y: 3 - 4 * along.y + (0.1 + R) * out.y,
      };
      // Pressed against it at 40 degrees, 180 frames a second.
      const v = 1.6 / 180;
      const [f, n] = [v * Math.cos(0.7), v * Math.sin(0.7)];
      const d = { x: along.x * f - out.x * n, y: along.y * f - out.y * n };
      for (let i = 0; i < 900; i++) {
        const q = slideCircle(p, d, R, walls);
        expect((q.x - p.x) * along.x + (q.y - p.y) * along.y).toBeCloseTo(f, 6);
        p = q;
      }
      expect(gap(p, wall)).toBeCloseTo(R, 3);
    }
  });

  it("stops in a corner and does not tremble there", () => {
    const walls = flat(box(0, -0.1, 10, 0.2), box(-0.1, 0, 0.2, 10));
    let p = { x: 0.6, y: 0.5 };
    for (let i = 0; i < 200; i++) p = slideCircle(p, { x: -0.006, y: -0.007 }, R, walls);
    expect(p.x).toBeCloseTo(R, 3);
    expect(p.y).toBeCloseTo(R, 3);
    const q = slideCircle(p, { x: -0.006, y: -0.007 }, R, walls);
    expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(1e-3);
  });

  it("does not squeeze through a gap narrower than the body, but passes a wider one", () => {
    const pass = (width: number) => {
      const walls = flat(box(-2 - width / 2, 0, 4, 0.2), box(2 + width / 2, 0, 4, 0.2));
      let p = { x: 0.03, y: 1 };
      for (let i = 0; i < 400; i++) p = slideCircle(p, { x: 0, y: -0.009 }, R, walls);
      return p.y;
    };
    expect(pass(0.5)).toBeGreaterThan(0.1);
    expect(pass(0.6)).toBeLessThan(-1);
  });

  it("never jumps through a thin wall in one long frame", () => {
    const p = slideCircle({ x: 0, y: 1 }, { x: 0.2, y: -3 }, R, flat(box(0, 0, 10, 0.08)));
    expect(p.y).toBeGreaterThan(0.04 + R - 1e-3);
  });

  it("eases out of a door that closed on it and lets it out of a box", () => {
    const door = flat(box(0, 0, 0.9, 0.08));
    let p: Vec2 = { x: 0, y: 0.1 };
    let calls = 0;
    while (p.y < 0.04 + R - 1e-3 && calls++ < 100) {
      const q = slideCircle(p, { x: 0, y: 0 }, R, door, 0.01);
      expect(q.y - p.y).toBeLessThan(0.0101);
      p = q;
    }
    expect(calls).toBeLessThan(30);
    p = { x: 0, y: 0 };
    for (let i = 0; i < 60; i++)
      p = slideCircle(p, { x: 0, y: 0.01 }, R, flat(box(0, 0, 0.8, 0.8)));
    expect(p.y).toBeGreaterThan(0.55);
  });

  it("keeps its distance to every wall of the sample house on a random walk", () => {
    const file = new URL("../../../apps/web/public/samples/daire-2-1.json", import.meta.url);
    const floor = normalizePlan(Plan.parse(JSON.parse(readFileSync(file, "utf8")))).plan.floors[0]!;
    const all = wallColliderBoxes(floor.walls, floor.openings);
    const walls = slideBoxes(all, BODY);
    const solid = all.filter((b) => b.center.y - b.halfExtents.y < BODY.height);
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let p: Vec2 = { x: 3.2, y: 7 };
    let yaw = 0;
    let nearest = Infinity;
    let longest = 0;
    for (let i = 0; i < 30_000; i++) {
      if (i % 40 === 0) yaw += (random() - 0.5) * 2.5;
      const q = slideCircle(p, { x: Math.cos(yaw) * 0.027, y: Math.sin(yaw) * 0.027 }, R, walls);
      longest = Math.max(longest, Math.hypot(q.x - p.x, q.y - p.y));
      p = q;
      for (const b of solid) nearest = Math.min(nearest, gap(p, b));
    }
    expect(longest).toBeLessThan(0.0275);
    expect(nearest).toBeGreaterThan(R - 1e-3);
  });
});
