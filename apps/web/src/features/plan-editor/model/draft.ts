import { Plan } from "@ev3d/plan-core";

/** The editor's working plan, kept in localStorage so a reload or the 3D view never loses it. */
export const DRAFT_KEY = "ev3d.draft.v1";

export function saveDraft(plan: Plan, storage: Pick<Storage, "setItem"> = localStorage): boolean {
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(plan));
    return true;
  } catch {
    // Quota exceeded (large background image) or storage disabled: keep working in memory.
    return false;
  }
}

export function loadDraft(storage: Pick<Storage, "getItem"> = localStorage): Plan | null {
  try {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = Plan.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
