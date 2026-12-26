import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ACCEPTED_EXTENSIONS } from "@ev3d/importers/detect";
import { HouseBuild } from "@/features/home/HouseBuild";
import { LangSwitch } from "@/i18n/LangSwitch";
import { t } from "@/i18n";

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
    <div
      className="mat mat-surface flex min-h-dvh flex-col text-foreground"
      // A plan can be dropped anywhere on the mat.
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        pick(e.dataTransfer.files[0]);
      }}
    >
      <header className="flex items-center justify-between px-5 pt-5 sm:px-10 sm:pt-7">
        <p className="wordmark">EV3D</p>
        <div className="flex items-center gap-2">
          {hasProjects && (
            <Button variant="ghost" onClick={onProjects} data-testid="open-projects">
              {t("Projelerim")}
            </Button>
          )}
          <LangSwitch />
        </div>
      </header>
      <main className="grid flex-1 gap-x-10 gap-y-8 px-5 pt-6 pb-8 sm:px-10 lg:grid-cols-[minmax(20rem,26rem)_1fr] lg:grid-rows-[1fr_1.35fr] xl:gap-x-16">
        <div className="lg:self-end">
          <h1 className="font-display text-[clamp(3.25rem,7vw,5.75rem)] leading-[0.88] font-extrabold tracking-[-0.015em] text-balance">
            {t("Çizimden eve")}
          </h1>
          <p className="mt-5 max-w-[34ch] text-lg leading-snug text-muted-foreground">
            {t("Ev planını yükle, maketini kursun. Eşyalarını yerleştir, sonra içinde dolaş.")}
          </p>
        </div>
        <div className="flex min-h-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-[calc(100dvh-9rem)] lg:min-h-[30rem]">
          <HouseBuild />
        </div>
        <div className="flex max-w-xl flex-col gap-5">
          <button
            type="button"
            data-testid="upload-zone"
            onClick={() => input.current?.click()}
            className={`rounded-md bg-primary px-5 py-5 text-left text-primary-foreground shadow-[0_5px_0_var(--primary-edge)] transition-[transform,box-shadow,background-color] duration-100 ease-out hover:bg-(--primary-hover) active:translate-y-[3px] active:shadow-[0_2px_0_var(--primary-edge)] ${drag ? "outline-4 outline-offset-4 outline-white" : ""}`}
          >
            <span className="block font-display text-4xl leading-none font-extrabold">
              {drag ? t("Buraya bırak") : t("Planını yükle")}
            </span>
            <span className="mt-2.5 block text-sm">
              {t("Fotoğraf, resim, PDF, DXF, DWG, SVG, IFC, GLB veya OBJ. Dosyan cihazında kalır.")}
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
            <p className="rounded-md bg-note px-4 py-3 text-sm text-note-foreground" role="alert">
              {t(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button size="lg" variant="outline" className="board" onClick={onNew}>
              {t("Boş plan çiz")}
            </Button>
            <Button size="lg" variant="outline" className="board" onClick={onSample3D}>
              {t("Örnek evi 3D aç")}
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {lastProject && (
              <button
                type="button"
                className="underline underline-offset-4 hover:decoration-2"
                onClick={onDraft}
                data-testid="continue-project"
              >
                {t(`Son projeye devam et (${lastProject})`)}
              </button>
            )}
            <button
              type="button"
              className="underline underline-offset-4 hover:decoration-2"
              onClick={onSample}
            >
              {t("Örnek evin planını düzenle")}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
