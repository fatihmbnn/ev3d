import type { Plan } from "@ev3d/plan-core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { projectFileName } from "@/features/projects/fileFormat";
import type { ViewState } from "@/features/projects/repo";
import { downloadBlob } from "./download";
import { exportGlb, projectFileBlob } from "./exporters";
import { requestScreenshot } from "./captureFrame";
import { recordShow } from "./video";
import { t } from "@/i18n";

type Job = "project" | "glb" | "png" | "buildup" | "tour";

const LABEL: Record<Job, string> = {
  project: "Proje dosyası (.ev3d.json)",
  glb: "3D model (.glb)",
  png: "Ekran görüntüsü (.png, 2×)",
  buildup: "Kurulum videosu",
  tour: "Oda turu videosu",
};

/** "Dışa aktar": project file, GLB of the house with furniture, 2× screenshot (doc §10), videos. */
export function ExportMenu({
  plan,
  view,
}: {
  plan: () => Plan | null;
  view: () => ViewState | null;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  // A 3D model plan has no rooms to build or walk through.
  const shows = !plan()?.source.model;
  const jobs = (Object.keys(LABEL) as Job[]).filter(
    (j) => shows || (j !== "buildup" && j !== "tour"),
  );

  const run = async (job: Job) => {
    const p = plan();
    if (!p) return;
    setBusy(job);
    setError(null);
    try {
      if (job === "project") {
        downloadBlob(await projectFileBlob(p, view()), projectFileName(p.name));
      } else if (job === "glb") {
        downloadBlob(await exportGlb(), projectFileName(p.name, ".glb"));
      } else if (job === "buildup" || job === "tour") {
        // The menu goes away while the show plays; the show bar has the progress and errors.
        await recordShow(job, p);
      } else {
        const blob = await requestScreenshot();
        if (!blob) throw new Error("Ekran görüntüsü alınamadı.");
        downloadBlob(blob, projectFileName(p.name, ".png"));
      }
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative" ref={box}>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="export-menu"
      >
        {t("Dışa aktar")}
      </Button>
      {open && (
        <div
          className="board board-panel menu-in absolute right-0 z-20 mt-2 w-72 p-1.5 max-lg:fixed max-lg:right-2 max-lg:max-h-[calc(100dvh-8rem)] max-lg:overflow-y-auto"
          role="menu"
        >
          {jobs.map((job) => (
            <button
              key={job}
              type="button"
              role="menuitem"
              disabled={busy !== null}
              onClick={() => void run(job)}
              className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
              data-testid={`export-${job}`}
            >
              {busy === job ? t("Hazırlanıyor…") : t(LABEL[job])}
            </button>
          ))}
          {error && (
            <p className="px-3 py-2 text-xs text-destructive" role="alert">
              {t(error)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
