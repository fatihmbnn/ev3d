import type { Plan } from "@ev3d/plan-core";
import { normalizePlan } from "@ev3d/plan-core";

export interface ExportCheck {
  plan: Plan;
  /** Problems worth a confirmation before opening 3D. */
  warnings: string[];
  /** Nothing to show in 3D at all. */
  blocked: string | null;
}

/** Runs normalize and summarizes what the user should know before "3D'ye Geç". */
export function checkForExport(plan: Plan): ExportCheck {
  const { plan: normalized, warnings } = normalizePlan(plan);
  const floor = normalized.floors[0]!;
  if (!floor.walls.length)
    return { plan: normalized, warnings, blocked: "Planda henüz duvar yok." };
  const out = [...warnings];
  if (!floor.rooms.length) out.unshift("Hiç kapalı oda yok: zemin ve tavan oluşmaz.");
  return { plan: normalized, warnings: out, blocked: null };
}
