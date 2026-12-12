import {
  DoorOpen,
  Eraser,
  MousePointer2,
  PenLine,
  Ruler,
  Scissors,
  SquareDashed,
  Tag,
} from "lucide-react";
import type { ComponentType } from "react";
import type { Tool } from "./editorStore";

export const TOOLS: {
  tool: Tool;
  label: string;
  key: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { tool: "select", label: "Seç / taşı", key: "V", icon: MousePointer2 },
  { tool: "wall", label: "Duvar çiz", key: "W", icon: PenLine },
  { tool: "split", label: "Duvarı böl", key: "B", icon: Scissors },
  { tool: "delete", label: "Sil", key: "X", icon: Eraser },
  { tool: "door", label: "Kapı ekle", key: "D", icon: DoorOpen },
  { tool: "window", label: "Pencere ekle", key: "P", icon: SquareDashed },
  { tool: "room", label: "Oda isimlendir", key: "R", icon: Tag },
  { tool: "calibrate", label: "Ölçek kalibre et", key: "K", icon: Ruler },
];

/** True while the user types into a form field (shortcuts must not fire). */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return (
    !!t &&
    (t.tagName === "INPUT" ||
      t.tagName === "TEXTAREA" ||
      t.tagName === "SELECT" ||
      t.isContentEditable)
  );
}
