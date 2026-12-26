import { Redo2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canRedo, canUndo } from "./model/history";
import { useEditorStore } from "./editorStore";
import { TOOLS } from "./tools";

/** Left tool rail with shortcuts, plus undo/redo. */
export function Toolbar() {
  const tool = useEditorStore((s) => s.tool);
  const setTool = useEditorStore((s) => s.setTool);
  const history = useEditorStore((s) => s.history);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  return (
    <nav
      aria-label="Araçlar"
      className="mat flex w-14 flex-col items-center gap-1.5 bg-background py-2 text-foreground"
    >
      {TOOLS.map((t) => (
        <Button
          key={t.tool}
          size="icon"
          variant={tool === t.tool ? "on" : "ghost"}
          aria-pressed={tool === t.tool}
          aria-label={t.label}
          title={`${t.label} (${t.key})`}
          onClick={() => setTool(t.tool)}
        >
          <t.icon className="size-5" />
        </Button>
      ))}
      <div className="my-1 h-px w-8 bg-border" />
      <Button
        size="icon"
        variant="ghost"
        aria-label="Geri al"
        title="Geri al (Ctrl+Z)"
        disabled={!canUndo(history)}
        onClick={undo}
      >
        <Undo2 className="size-5" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label="Yinele"
        title="Yinele (Ctrl+Shift+Z)"
        disabled={!canRedo(history)}
        onClick={redo}
      >
        <Redo2 className="size-5" />
      </Button>
    </nav>
  );
}
