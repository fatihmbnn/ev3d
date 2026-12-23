import { Button } from "@/components/ui/button";
import { lockPointer } from "./controls/walkInput";
import { isTouchDevice, useViewerStore, type ViewMode } from "@/store/viewerStore";

const MODES: { mode: ViewMode; label: string }[] = [
  { mode: "orbit", label: "Maket" },
  { mode: "top", label: "Kuşbakışı" },
  { mode: "walk", label: "Gez" },
];

export function ModeSwitcher() {
  const mode = useViewerStore((s) => s.mode);
  const setMode = useViewerStore((s) => s.setMode);

  const select = (next: ViewMode) => {
    setMode(next);
    // Pointer lock needs this click as its user gesture.
    const canvas = useViewerStore.getState().canvas;
    if (next === "walk" && canvas && !isTouchDevice()) lockPointer(canvas);
  };

  return (
    <div role="group" aria-label="Görünüm modu" className="flex rounded-md border p-0.5">
      {MODES.map((m) => (
        <Button
          key={m.mode}
          size="sm"
          variant={mode === m.mode ? "default" : "ghost"}
          aria-pressed={mode === m.mode}
          onClick={() => select(m.mode)}
        >
          {m.label}
        </Button>
      ))}
    </div>
  );
}
