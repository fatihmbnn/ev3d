import { BoxGeometry, Matrix4 } from "three";
import { describe, expect, it } from "vitest";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { meshVolume, shadowCasters } from "./shadowCasters";

const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
const part = (w: number, h: number, d: number, x = 0, y = h / 2, z = 0) => ({
  geometry: new BoxGeometry(w, h, d),
  matrix: at(x, y, z),
});

describe("shadowCasters", () => {
  it("measures volume", () => {
    expect(meshVolume(part(2, 0.5, 1))).toBeCloseTo(1, 5);
  });

  it("drops the worktop and handles of a cabinet", () => {
    const body = part(0.6, 0.86, 0.58);
    const top = part(0.6, 0.04, 0.62, 0, 0.88);
    const handle = part(0.2, 0.01, 0.02, 0, 0.7, 0.31);
    expect(shadowCasters([body, top, handle])).toEqual([true, false, false]);
    // Trim around the whole cabinet has the larger box but next to no body.
    const trim = {
      geometry: mergeGeometries([
        new BoxGeometry(0.62, 0.02, 0.62).translate(0, 0.01, 0),
        new BoxGeometry(0.2, 0.01, 0.02).translate(0, 0.87, 0.31),
      ]),
      matrix: new Matrix4(),
    };
    expect(shadowCasters([trim, body])).toEqual([false, true]);
  });

  it("keeps the tap that stands above the counter", () => {
    const body = part(0.8, 0.9, 0.6);
    const tap = part(0.05, 0.35, 0.2, 0, 1.07);
    expect(shadowCasters([body, tap])).toEqual([true, true]);
  });

  it("keeps a table top above its legs", () => {
    const leg = (x: number, z: number) => new BoxGeometry(0.06, 0.72, 0.06).translate(x, 0.36, z);
    const legs = {
      geometry: mergeGeometries([leg(-0.8, -0.4), leg(0.8, -0.4), leg(-0.8, 0.4), leg(0.8, 0.4)]),
      matrix: new Matrix4(),
    };
    const top = part(1.7, 0.03, 0.9, 0, 0.735);
    expect(shadowCasters([legs, top])).toEqual([true, true]);
  });
});
