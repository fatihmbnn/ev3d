import { Button } from "@/components/ui/button";
import { EmptyScene } from "@/features/viewer/EmptyScene";

export function App() {
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b px-4 py-2">
        <h1 className="text-lg font-semibold">EV3D</h1>
        <Button size="sm" disabled>
          Planını yükle
        </Button>
      </header>
      <main className="relative min-h-0 flex-1">
        <EmptyScene />
      </main>
    </div>
  );
}
