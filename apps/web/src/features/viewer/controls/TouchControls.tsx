import nipplejs from "nipplejs";
import { useEffect, useRef } from "react";
import { addLook, joystickAxes, TOUCH_SENSITIVITY, walkInput } from "./walkInput";

/**
 * Mobile walk controls: a virtual joystick on the left half, drag-to-look on the right half.
 */
export function TouchControls() {
  const joyZone = useRef<HTMLDivElement>(null);
  const lookZone = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const zone = joyZone.current;
    if (!zone) return;
    const manager = nipplejs.create({ zone, mode: "dynamic", color: "white", size: 110 });
    manager.on("move", (evt) => {
      const { forward, right } = joystickAxes(evt.data.vector, evt.data.force);
      walkInput.joyForward = forward;
      walkInput.joyRight = right;
    });
    manager.on("end", () => {
      walkInput.joyForward = 0;
      walkInput.joyRight = 0;
    });
    return () => {
      manager.destroy();
      walkInput.joyForward = 0;
      walkInput.joyRight = 0;
    };
  }, []);

  useEffect(() => {
    const zone = lookZone.current;
    if (!zone) return;
    let last: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
      zone.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!last || e.pointerId !== last.id) return;
      addLook(e.clientX - last.x, e.clientY - last.y, TOUCH_SENSITIVITY);
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (last?.id === e.pointerId) last = null;
    };
    zone.addEventListener("pointerdown", down);
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerup", up);
    zone.addEventListener("pointercancel", up);
    return () => {
      zone.removeEventListener("pointerdown", down);
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerup", up);
      zone.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <div className="absolute inset-0 flex touch-none select-none">
      <div ref={joyZone} className="relative h-full w-1/2" data-testid="joystick-zone" />
      <div ref={lookZone} className="relative h-full w-1/2" data-testid="look-zone" />
    </div>
  );
}
