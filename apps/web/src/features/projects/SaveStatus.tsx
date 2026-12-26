import { useSaveStatus } from "./store";
import { t } from "@/i18n";

const LABEL = {
  idle: "",
  pending: "Kaydedilecek…",
  saving: "Kaydediliyor…",
  saved: "Kaydedildi",
  error: "Kaydedilemedi",
} as const;

/** "Kaydedildi" next to the project name; autosave runs 2 s after the last change. */
export function SaveStatus() {
  const state = useSaveStatus((s) => s.state);
  if (state === "idle") return null;
  return (
    <span
      className={`text-xs ${state === "error" ? "text-destructive" : "text-muted-foreground"}`}
      data-testid="save-status"
      data-state={state}
      role="status"
    >
      {t(LABEL[state])}
    </span>
  );
}
