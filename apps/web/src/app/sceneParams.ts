import { isQualityLevel } from "../features/viewer/quality/qualityProfiles";
import { useViewerStore } from "../store/viewerStore";

export interface SceneParams {
  time?: number;
  quality?: "low" | "medium" | "high";
  qa?: boolean;
  stats?: boolean;
}

/** QA defaults: noon sun on the plan's own orientation, medium profile. */
export const QA_TIME = 13;

/** Reads `time` (0–24) and `quality` (low|medium|high) from a query string. */
export function parseSceneParams(search: string): SceneParams {
  const q = new URLSearchParams(search);
  const out: SceneParams = {};
  const t = q.get("time");
  if (t !== null && t.trim() !== "" && Number.isFinite(Number(t))) {
    const n = Number(t);
    if (n >= 0 && n < 24) out.time = n;
  }
  const quality = q.get("quality");
  if (isQualityLevel(quality)) out.quality = quality;
  if (q.get("qa") === "1") out.qa = true;
  if (q.get("stats") === "1") out.stats = true;
  return out;
}

export function applySceneParams(search: string) {
  const p = parseSceneParams(search);
  const s = useViewerStore.getState();
  if (p.qa) {
    // Fixed profile (no PerformanceMonitor changes) and fixed sun, unless given explicitly.
    s.setQuality(p.quality ?? "medium");
    s.setTimeOfDay(p.time ?? QA_TIME);
  }
  if (p.time !== undefined) s.setTimeOfDay(p.time);
  if (p.quality) s.setQuality(p.quality);
  s.setFlags({ qa: !!p.qa, stats: !!p.stats });
}
