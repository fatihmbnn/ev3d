import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";

/** Frames of the sample house, made by tools/home (real renders of this app). */
const COUNT = 40;
const SIZE = { w: 1200, h: 1034 };
const frameUrl = (i: number) => `/assets/home/${String(i).padStart(2, "0")}.webp`;

/** Where each stage of the build-up starts on the ruler (viewer/buildup/timeline.ts). */
const STAGES = [
  { at: 0, label: "Çizim" },
  { at: 0.16, label: "Duvarlar" },
  { at: 0.37, label: "Kapılar" },
  { at: 0.55, label: "Eşyalar" },
] as const;

const PLAY_SECONDS = 6;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The sample house growing out of its drawing, with a ruler to build it by hand. Plays once when
 * the pictures have arrived; touching the ruler takes over.
 */
export function HouseBuild() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frames = useRef<(HTMLImageElement | undefined)[]>([]);
  const [value, setValue] = useState(() => (reducedMotion() ? 1 : 0));
  const [loaded, setLoaded] = useState(0);
  const touched = useRef(false);

  useEffect(() => {
    let alive = true;
    const load = async (i: number) => {
      const img = new Image();
      img.src = frameUrl(i);
      await img.decode().catch(() => undefined);
      if (!alive) return;
      if (img.naturalWidth) frames.current[i] = img;
      setLoaded((n) => n + 1);
    };
    void (async () => {
      // The picture shown first comes before the others.
      const first = reducedMotion() ? COUNT - 1 : 0;
      await load(first);
      if (!alive) return;
      for (let i = 0; i < COUNT; i++) if (i !== first) void load(i);
    })();
    return () => {
      alive = false;
      setLoaded(0);
    };
  }, []);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    const want = Math.round(value * (COUNT - 1));
    // Until every frame is here, the nearest one stands in.
    let img: HTMLImageElement | undefined;
    for (let d = 0; d < COUNT && !img; d++) {
      img = frames.current[want - d] ?? frames.current[want + d];
    }
    if (!img) return;
    c.clearRect(0, 0, SIZE.w, SIZE.h);
    c.drawImage(img, 0, 0, SIZE.w, SIZE.h);
  }, [value, loaded]);

  const ready = loaded >= COUNT;
  useEffect(() => {
    if (!ready || touched.current || reducedMotion()) return;
    let raf = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      if (touched.current) return;
      start ??= now + 700;
      const done = Math.min(1, Math.max(0, (now - start) / 1000 / PLAY_SECONDS));
      setValue(done);
      if (done < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  const stage = STAGES.findLast((s) => value >= s.at)!;
  const take = () => {
    touched.current = true;
  };
  return (
    <figure className="flex min-h-0 flex-1 flex-col gap-5" data-testid="house-build">
      <canvas
        ref={canvas}
        width={SIZE.w}
        height={SIZE.h}
        role="img"
        aria-label={t("Örnek 2+1 daire: çizimden eşyalı 3D makete")}
        className="min-h-0 w-full flex-1 object-contain"
      />
      <figcaption className="mx-auto w-full max-w-3xl">
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          value={value}
          onPointerDown={take}
          onKeyDown={take}
          onChange={(e) => {
            take();
            setValue(Number(e.target.value));
          }}
          aria-label={t("Evi kur")}
          aria-valuetext={value === 1 ? t("Ev hazır") : t(stage.label)}
          className="ruler ruler-lg block w-full"
        />
        <div className="relative mt-3.5 h-6 text-sm" aria-hidden>
          {STAGES.map((s) => (
            <span
              key={s.at}
              className={`absolute ${s === stage ? "font-semibold text-foreground" : "text-muted-foreground"}`}
              style={{ left: `calc(${s.at} * (100% - 18px))` }}
            >
              {t(s.label)}
            </span>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
