import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { useFpsStore } from "./fpsStore";
import { t } from "@/i18n";

/** Rolling FPS over the last `WINDOW_MS`, published for the overlay and for QA scripts. */
const WINDOW_MS = 10_000;

/** Inside the Canvas: samples frame times. */
export function FpsMeter() {
  const frames = useRef<number[]>([]);
  const start = useRef<number | null>(null);
  const lastPublish = useRef(0);
  useFrame(() => {
    const now = performance.now();
    start.current ??= now;
    const f = frames.current;
    f.push(now);
    while (f.length && now - f[0]! > WINDOW_MS) f.shift();
    if (now - lastPublish.current > 500) {
      lastPublish.current = now;
      const recent = f.filter((t) => now - t <= 1000).length;
      const full = now - start.current >= WINDOW_MS;
      useFpsStore.getState().set(recent, full ? (f.length - 1) / ((now - f[0]!) / 1000) : null);
    }
  });
  useEffect(() => {
    if (!import.meta.env.DEV && !new URLSearchParams(location.search).has("stats")) return;
    (window as unknown as Record<string, unknown>).__ev3dStats = () => useFpsStore.getState();
  }, []);
  return null;
}

/** Outside the Canvas: small overlay. */
export function FpsReadout() {
  const fps = useFpsStore((s) => s.fps);
  const avg = useFpsStore((s) => s.avg10s);
  return (
    <div
      data-testid="fps"
      className="pointer-events-none absolute top-2 right-2 rounded bg-mat/90 px-2 py-1 font-mono text-xs text-white"
    >
      {fps} FPS{avg !== null && t(` · 10 sn ort. ${avg.toFixed(1)}`)}
    </div>
  );
}
