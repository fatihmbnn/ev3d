/** Render quality profiles (doc §8.5). */
export type QualityLevel = "low" | "medium" | "high";

export interface QualityProfile {
  level: QualityLevel;
  /** Max device pixel ratio. */
  dpr: number;
  shadowMapSize: number;
  /** Shadows from the sun only (no lamp shadows). */
  lampShadows: boolean;
  ao: { halfRes: boolean; quality: "performance" | "low" | "medium" | "high" };
  /** Samples per pixel for thin edges; SMAA cleans up the rest. */
  msaa: 0 | 2 | 4;
  bloom: boolean;
  hdri: "1k" | "2k";
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    level: "low",
    dpr: 1,
    shadowMapSize: 1024,
    lampShadows: false,
    ao: { halfRes: true, quality: "performance" },
    msaa: 0,
    bloom: false,
    hdri: "1k",
  },
  medium: {
    level: "medium",
    dpr: 1.5,
    shadowMapSize: 2048,
    lampShadows: false,
    ao: { halfRes: false, quality: "medium" },
    msaa: 4,
    bloom: true,
    hdri: "1k",
  },
  high: {
    level: "high",
    dpr: 2,
    shadowMapSize: 4096,
    lampShadows: true,
    ao: { halfRes: false, quality: "high" },
    msaa: 4,
    bloom: true,
    hdri: "2k",
  },
};

/**
 * What is drawn while walking on medium. Every frame differs there, and at 6 ms each a large
 * window just misses the pace of a 144–180 Hz screen, which shows as stutter. "High" is left
 * alone: whoever picks it wants the picture.
 */
export const walkingProfile = (profile: QualityProfile): QualityProfile =>
  profile.level === "medium"
    ? { ...profile, ao: { ...profile.ao, halfRes: true }, msaa: 0 }
    : profile;

export const QUALITY_LABELS: Record<QualityLevel, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
};

const ORDER: QualityLevel[] = ["low", "medium", "high"];

/** One level lower, or the same level when already at the bottom. */
export const stepDown = (level: QualityLevel): QualityLevel =>
  ORDER[Math.max(0, ORDER.indexOf(level) - 1)]!;

/** Starting profile: low on touch devices (phones/tablets), medium elsewhere. */
export const defaultQuality = (touch: boolean): QualityLevel => (touch ? "low" : "medium");

/** FPS below which PerformanceMonitor steps the profile down (doc §8.5). */
export const MIN_FPS = 45;

/** PerformanceMonitor bounds: decline under MIN_FPS, incline above the refresh rate margin. */
export const fpsBounds = (refreshRate: number): [number, number] => [
  MIN_FPS,
  Math.max(MIN_FPS + 10, Math.min(refreshRate, 120) - 2),
];

export function isQualityLevel(v: unknown): v is QualityLevel {
  return v === "low" || v === "medium" || v === "high";
}
