import { FileUp, PencilRuler, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ACCEPTED_EXTENSIONS } from "@ev3d/importers/detect";

interface Props {
  /** Name of the project "Son projeye devam et" opens, if any. */
  lastProject: string | null;
  /** True when "Projelerim" has something to show. */
  hasProjects: boolean;
  onNew: () => void;
  onDraft: () => void;
  onProjects: () => void;
  onSample: () => void;
  onSample3D: () => void;
  onFile: (file: File) => void;
}

/** Start page (doc §13): upload a plan image, draw an empty plan, or try the sample house. */
export function HomeScreen({
  lastProject,
  hasProjects,
  onNew,
  onDraft,
  onProjects,
  onSample,
  onSample3D,
  onFile,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    if (!file) return;
    const ext = `.${file.name.toLowerCase().split(".").pop()}`;
    const project = file.name.toLowerCase().endsWith(".ev3d.json");
    if (!project && !ACCEPTED_EXTENSIONS.includes(ext) && !file.type.startsWith("image/")) {
      setError(
        "Bu dosya türü desteklenmiyor. Resim, PDF, DXF, DWG, SVG, IFC, GLB, OBJ veya .ev3d.json yükleyebilirsin.",
      );
      return;
    }
    setError(null);
    onFile(file);
  };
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
        <button
          type="button"
          data-testid="upload-zone"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            pick(e.dataTransfer.files[0]);
          }}
          className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center transition-colors hover:bg-muted ${drag ? "border-primary bg-muted" : ""}`}
        >
          <FileUp className="size-8" />
          <span className="font-medium">Planını yükle</span>
          <span className="text-xs text-muted-foreground">
            Resim, telefon fotoğrafı, PDF, DXF, DWG, SVG, IFC veya GLB/OBJ. Sürükle bırak ya da
            tıkla. Analiz bu cihazda yapılır.
          </span>
        </button>
        <input
          ref={input}
          type="file"
          accept={`${ACCEPTED_EXTENSIONS.join(",")},.ev3d.json,image/*`}
          className="hidden"
          data-testid="upload-input"
          onChange={(e) => pick(e.target.files?.[0])}
        />
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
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
          {lastProject && (
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={onDraft}
              data-testid="continue-project"
            >
              Son projeye devam et ({lastProject})
            </button>
          )}
          {hasProjects && (
            <button
              type="button"
              className="underline underline-offset-4"
              onClick={onProjects}
              data-testid="open-projects"
            >
              Projelerim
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
