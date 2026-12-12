import { describe, expect, it } from "vitest";
import { canRedo, canUndo, HISTORY_LIMIT, initHistory, push, redo, replace, undo } from "./history";

describe("history", () => {
  it("undoes and redoes, and a new edit clears redo", () => {
    let h = initHistory(1);
    h = push(h, 2);
    h = push(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(canUndo(h)).toBe(false);
    h = push(h, 9);
    expect(canRedo(h)).toBe(false);
  });

  it("replace changes the present without an undo step; identical push is a no-op", () => {
    let h = push(initHistory("a"), "b");
    h = replace(h, "b'");
    expect(h.past).toEqual(["a"]);
    expect(push(h, h.present)).toBe(h);
  });

  it("caps the number of steps", () => {
    let h = initHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = push(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});
