/**
 * Time-of-day lighting model. Pure functions, no three.js.
 *
 * Plan convention: with `northAngle = 0` north is plan −y, i.e. 3D −Z; east is +X.
 * `northAngle` (degrees) rotates north clockwise when the plan is seen from above.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TimeLighting {
  /** Unit vector from the scene towards the sun (y > 0 by day). */
  sunDir: Vec3;
  /** Sun elevation above the horizon in degrees (negative at night). */
  elevation: number;
  /** DirectionalLight intensity (0 when the sun is down). */
  sunIntensity: number;
  sunColor: string;
  /** Environment (HDRI) intensity multiplier. */
  envIntensity: number;
  /** Room lamps on. */
  lampsOn: boolean;
  /** Lamp intensity factor 0..1 (dim in the evening, full at night). */
  lampLevel: number;
  /** Background tint used behind the HDRI-lit scene. */
  skyColor: string;
}

export const SUNRISE = 6;
export const SUNSET = 19;
/** Peak elevation at solar noon (≈ Istanbul, equinox-to-summer average). */
const MAX_ELEVATION = 58;
const DEG = Math.PI / 180;

export const TIME_PRESETS = [
  { id: "morning", label: "Sabah", hour: 8.5 },
  { id: "noon", label: "Öğle", hour: 13 },
  { id: "evening", label: "Akşam", hour: 18.5 },
  { id: "night", label: "Gece", hour: 22 },
] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (shift: number) => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, t));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0")}`;
}

/** Normalises any hour to [0, 24). */
export const wrapHour = (h: number) => ((h % 24) + 24) % 24;

/**
 * Sun azimuth (degrees clockwise from north) and elevation for a local hour.
 * The sun rises in the east, culminates in the south at the midpoint of the day, sets in the west.
 */
export function sunAngles(hour: number): { azimuth: number; elevation: number } {
  const h = wrapHour(hour);
  const day = SUNSET - SUNRISE;
  const t = (h - SUNRISE) / day; // 0 at sunrise, 1 at sunset; outside → night
  const azimuth = 90 + t * 180;
  const elevation = MAX_ELEVATION * Math.sin(t * Math.PI) - (t < 0 || t > 1 ? 10 : 0);
  return { azimuth, elevation: t < 0 || t > 1 ? Math.min(elevation, -5) : elevation };
}

/** Direction towards a sun at the given azimuth/elevation, in 3D scene axes. */
export function sunDirection(azimuthDeg: number, elevationDeg: number, northAngleDeg = 0): Vec3 {
  const a = (azimuthDeg + northAngleDeg) * DEG;
  const e = elevationDeg * DEG;
  const horizontal = Math.cos(e);
  return { x: Math.sin(a) * horizontal, y: Math.sin(e), z: -Math.cos(a) * horizontal };
}

export function lightingForTime(hour: number, northAngle = 0): TimeLighting {
  const { azimuth, elevation } = sunAngles(hour);
  const up = clamp01(elevation / 25); // 0 at the horizon, 1 above 25°
  const day = elevation > 0;
  // Twilight factor: 1 at the horizon, 0 at −8° (lamps fade in through dusk).
  const twilight = day ? 0 : clamp01(1 + elevation / 8);
  const lampLevel = day ? (elevation < 8 ? 0.5 : 0) : 1;
  return {
    sunDir: sunDirection(azimuth, Math.max(elevation, 2), northAngle),
    elevation,
    sunIntensity: day ? lerp(0.8, 4.2, up) : 0,
    sunColor: mixHex("#ffb070", "#fff6ea", up),
    envIntensity: day ? lerp(0.35, 1, up) : lerp(0.04, 0.2, twilight),
    lampsOn: lampLevel > 0,
    lampLevel,
    skyColor: day ? mixHex("#e9c9a8", "#e9eef3", up) : mixHex("#141a26", "#4a4a5a", twilight),
  };
}
