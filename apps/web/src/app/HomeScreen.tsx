import { FileUp, PencilRuler, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  hasDraft: boolean;
  onNew: () => void;
  onDraft: () => void;
  onSample: () => void;
  onSample3D: () => void;
}

/** Start page (doc §13): upload (Faz 5), draw an empty plan, or try the sample house. */
export function HomeScreen({ hasDraft, onNew, onDraft, onSample, onSample3D }: Props) {
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="border-b px-4 py-2">
        <h1 className="text-lg font-semibold">EV3D</h1>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 p-6">
        <div>
          <h2 className="text-2xl font-semibold">Ev planını 3D gez</h2>
          <p className="text-muted-foreground">
            Planını yükle ya da kendin çiz; duvarları düzelt, sonra evin içinde dolaş.
          </p>
        </div>
        <div
          aria-disabled
          className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center text-muted-foreground"
        >
          <FileUp className="size-8" />
          <p className="font-medium">Planını yükle</p>
          <p className="text-xs">
            Resim, PDF, DXF, DWG, IFC, SVG: plan içe aktarma yakında (Faz 5).
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button size="lg" className="h-auto justify-start gap-3 py-4" onClick={onNew}>
            <PencilRuler className="size-5" />
            <span className="text-left">
              <span className="block">Boş plan çiz</span>
              <span className="block text-xs font-normal opacity-80">Duvarları tıklayarak çiz</span>
            </span>
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="h-auto justify-start gap-3 py-4"
            onClick={onSample}
          >
            <Sparkles className="size-5" />
            <span className="text-left">
              <span className="block">Örnek ev ile dene</span>
              <span className="block text-xs font-normal text-muted-foreground">
                2+1 daireyi düzenle
              </span>
            </span>
          </Button>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {hasDraft && (
            <button type="button" className="underline underline-offset-4" onClick={onDraft}>
              Son taslağa devam et
            </button>
          )}
          <button type="button" className="underline underline-offset-4" onClick={onSample3D}>
            Örnek evi doğrudan 3D'de aç
          </button>
        </div>
      </main>
    </div>
  );
}
