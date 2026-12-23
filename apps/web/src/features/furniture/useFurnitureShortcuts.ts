import { wrapAngle } from "@ev3d/plan-core";
import { useEffect } from "react";
import { loadCatalog } from "./catalog";
import { useFurnitureStore } from "./furnitureStore";
import { getFurnitureBridge } from "./placement";

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Del, Ctrl+D, R (90°), Esc, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y for furniture. */
export function useFurnitureShortcuts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const s = useFurnitureStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const done = () => {
        e.preventDefault();
        getFurnitureBridge()?.invalidate();
      };
      if (mod && key === "z") {
        if (e.shiftKey) s.redo();
        else s.undo();
        return done();
      }
      if (mod && key === "y") {
        s.redo();
        return done();
      }
      const item = s.history.present.find((f) => f.id === s.selectedId);
      if (!item) return;
      if (key === "delete" || key === "backspace") {
        s.remove(item.id);
        return done();
      }
      if (mod && key === "d") {
        e.preventDefault();
        void loadCatalog().then((c) => {
          const spec = c.items.find((i) => i.id === item.catalogId);
          s.duplicate(item.id, (spec?.dimensions.w ?? 0.5) * item.scale * (item.stretch ?? 1));
          getFurnitureBridge()?.invalidate();
        });
        return;
      }
      if (!mod && key === "r") {
        s.update(item.id, { rotationY: wrapAngle(item.rotationY + Math.PI / 2) });
        return done();
      }
      if (key === "escape") {
        s.select(null);
        return done();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
