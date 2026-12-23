import type { FurnitureInstance } from "@ev3d/plan-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFurnitureStore } from "./furnitureStore";

const item = (id: string, x = 1): FurnitureInstance => ({
  id,
  catalogId: "sofa_01",
  position: { x, y: 0, z: 1 },
  rotationY: 0,
  scale: 1,
  materialOverrides: {},
});

const s = () => useFurnitureStore.getState();

describe("furniture store", () => {
  const saved = vi.fn();
  beforeEach(() => {
    saved.mockReset();
    s().load([item("a")], saved);
  });

  it("undoes and redoes every operation", () => {
    s().add(item("b", 3));
    s().update("b", { position: { x: 4, y: 0, z: 1 } });
    s().update("b", { rotationY: Math.PI / 2 });
    s().update("b", { materialOverrides: { ana: "kumas_gri" } });
    const dup = s().duplicate("b", 2)!;
    s().update("a", { locked: true });
    s().remove("b");
    const steps = 7;
    expect(s().history.past).toHaveLength(steps);
    expect(saved).toHaveBeenCalledTimes(steps);

    const states: FurnitureInstance[][] = [];
    for (let i = 0; i < steps; i++) {
      states.push(s().history.present);
      s().undo();
    }
    expect(s().history.present).toEqual([item("a")]);
    for (let i = 0; i < steps; i++) s().redo();
    expect(s().history.present.map((f) => f.id)).toEqual(["a", dup]);
    expect(s().history.present[0]!.locked).toBe(true);
    expect(states[0]).toBe(s().history.present);
  });

  it("selects added and duplicated items and clears the selection on delete", () => {
    s().add(item("b"));
    expect(s().selectedId).toBe("b");
    s().remove("b");
    expect(s().selectedId).toBeNull();
  });

  it("undoes a decor style with its room finishes, and keeps them through later edits", () => {
    const dark = { r1: { floorMaterial: "parquet_walnut", wallMaterial: "paint_grey" } };
    s().restyle([{ ...item("a"), materialOverrides: { ana: "kumas_lacivert" } }], dark);
    expect(s().finishes).toBe(dark);
    expect(saved).toHaveBeenLastCalledWith(s().history.present, dark);
    s().add(item("b", 3));
    expect(s().finishes).toBe(dark);
    s().undo();
    expect(s().finishes).toBe(dark);
    s().undo();
    expect(s().finishes).toBeNull();
    expect(saved).toHaveBeenLastCalledWith([item("a")], null);
    s().redo();
    expect(s().finishes).toBe(dark);
    expect(s().history.present[0]!.materialOverrides).toEqual({ ana: "kumas_lacivert" });
  });

  it("does not record no-op updates or locked moves", () => {
    s().update("a", { locked: true });
    s().update("a", { position: { x: 9, y: 0, z: 9 } });
    s().remove("a");
    expect(s().history.past).toHaveLength(1);
  });

  it("drops a stale selection on undo", () => {
    s().add(item("b"));
    s().undo();
    expect(s().selectedId).toBeNull();
  });
});
