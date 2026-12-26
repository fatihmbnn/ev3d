import {
  detectFormat,
  type DxfFile,
  type FileFormat,
  type LayerRole,
  type ScaleSource,
} from "@ev3d/importers";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { startProject } from "@/features/projects/store";
import {
  convertDwg,
  importDxf,
  importIfcModel,
  importIfcPlan,
  importModel,
  importPdfPage,
  importSvg,
  openPdf,
  pdfThumbnail,
  readDxfText,
  resolveRoles,
  ROLE_TR,
  type FormatResult,
  type PdfDoc,
} from "./formats";
import { importImageFile } from "./importImage";
import { LangSwitch } from "@/i18n/LangSwitch";
import { percent, t } from "@/i18n";

interface Props {
  file: File;
  /** The imported plan is saved as a new project with this id. */
  onDone: (target: "editor" | "viewer", project: string) => void;
  onCancel: () => void;
}

const CHANNEL: Record<string, string> = {
  ok: "çalıştı",
  off: "kapalı",
  unavailable: "model yok",
  failed: "hata",
};
const SCALE: Record<ScaleSource, string> = {
  areas: "oda alanlarından",
  dimensions: "ölçü yazılarından",
  doors: "kapı genişliğinden",
  thickness: "duvar kalınlığından",
};
const FORMAT_TR: Record<FileFormat, string> = {
  image: "Resim",
  pdf: "PDF",
  dxf: "DXF",
  dwg: "DWG",
  ifc: "IFC",
  svg: "SVG",
  glb: "GLB",
  gltf: "glTF",
  obj: "OBJ",
};

type Step =
  | { kind: "running"; label: string; fraction: number }
  | { kind: "pdf-page"; doc: PdfDoc }
  | { kind: "dxf-layers"; dxf: DxfFile; format: "dxf" | "dwg" }
  | { kind: "ifc-mode" }
  | { kind: "result"; result: FormatResult; project: string }
  | { kind: "error"; message: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Import of any supported file (doc §4): detects the format from the file's bytes, asks what
 * only the user can answer (PDF page, DXF layer roles and units, IFC mode), shows progress and
 * a short report, then hands the plan to the 2D correction screen (models: to 3D).
 */
export function ImportScreen({ file, onDone, onCancel }: Props) {
  const [step, setStep] = useState<Step>({ kind: "running", label: "Dosya okunuyor", fraction: 0 });
  const [format, setFormat] = useState<FileFormat | null>(null);
  const started = useRef(false);
  const progress = (label: string, fraction: number) =>
    setStep({ kind: "running", label, fraction });

  const run = (job: () => Promise<FormatResult>) => {
    progress("Başlıyor", 0);
    job()
      .then(async (result) => {
        const project = await startProject(result.plan);
        setStep({ kind: "result", result, project });
      })
      .catch((e: unknown) => setStep({ kind: "error", message: message(e) }));
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
        const fmt = detectFormat(head, file.name);
        setFormat(fmt);
        if (!fmt) {
          throw new Error(
            "Dosya türü tanınmadı. Desteklenenler: PNG, JPG, WebP, HEIC, PDF, DXF, DWG, SVG, IFC, GLB, OBJ.",
          );
        }
        switch (fmt) {
          case "image":
            return run(async () => {
              const r = await importImageFile(file, progress);
              return {
                plan: r.plan,
                warnings: r.warnings,
                lines: [
                  `${r.report.walls} duvar, ${r.plan.floors[0]!.openings.length} kapı/pencere, ${r.plan.floors[0]!.rooms.length} oda bulundu (${r.seconds.toFixed(1)} sn).`,
                  `Ölçek ${SCALE[r.report.scale.source]}: ${r.report.scale.pixelsPerMeter.toFixed(1)} piksel/m.`,
                  `Yapay zekâ: ${CHANNEL[r.report.ml]} · OCR: ${CHANNEL[r.report.ocr]}`,
                ],
                target: "editor",
              };
            });
          case "pdf": {
            progress("PDF açılıyor", 0.05);
            const doc = await openPdf(file);
            if (doc.numPages > 1) return setStep({ kind: "pdf-page", doc });
            return run(() => importPdfPage(doc, 1, file.name, progress));
          }
          case "dxf":
            return setStep({
              kind: "dxf-layers",
              dxf: readDxfText(await file.text()),
              format: "dxf",
            });
          case "dwg": {
            progress("DWG sunucuda DXF'e çevriliyor", 0.2);
            const text = await convertDwg(file);
            return setStep({ kind: "dxf-layers", dxf: readDxfText(text), format: "dwg" });
          }
          case "svg":
            return run(() => importSvg(file));
          case "ifc":
            return setStep({ kind: "ifc-mode" });
          case "glb":
          case "gltf":
          case "obj":
            return run(() => importModel(file, progress));
        }
      } catch (e) {
        setStep({ kind: "error", message: message(e) });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  return (
    <div className="mat mat-surface flex min-h-dvh flex-col text-foreground">
      <header className="flex items-center justify-between px-5 pt-5 sm:px-10 sm:pt-7">
        <h1 className="wordmark">EV3D</h1>
        <LangSwitch />
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-5 p-5">
        <h2 className="font-display text-6xl leading-none font-extrabold">
          {step.kind === "result" ? t("Plan hazır") : t("Plan okunuyor")}
        </h2>
        <p className="truncate text-muted-foreground" data-testid="import-file">
          {file.name}
          {format && ` · ${t(FORMAT_TR[format])}`}
        </p>
        {step.kind === "running" && <Progress label={step.label} fraction={step.fraction} />}
        {step.kind === "pdf-page" && (
          <PdfPagePicker
            doc={step.doc}
            onPick={(n) => run(() => importPdfPage(step.doc, n, file.name, progress))}
          />
        )}
        {step.kind === "dxf-layers" && (
          <DxfLayerMapper
            dxf={step.dxf}
            onCancel={onCancel}
            onContinue={(roles, units) =>
              run(async () => importDxf(step.dxf, file.name, roles, units, step.format))
            }
          />
        )}
        {step.kind === "ifc-mode" && (
          <Choice
            title={t("IFC nasıl açılsın?")}
            options={[
              {
                id: "plan",
                label: t("Plana çevir (önerilen)"),
                hint: t("Duvar, kapı, pencere ve odalar düzenlenebilir plana dönüşür."),
                run: () => run(() => importIfcPlan(file, progress)),
              },
              {
                id: "model",
                label: t("Modeli olduğu gibi göster"),
                hint: t("IFC geometrisi aynen gösterilir; duvar düzenlenemez."),
                run: () => run(() => importIfcModel(file, progress)),
              },
            ]}
          />
        )}
        {step.kind === "error" && (
          <div className="flex flex-col gap-3">
            <p
              className="rounded-md bg-note p-4 text-note-foreground"
              role="alert"
              data-testid="import-error"
            >
              {t(`İçe aktarma başarısız: ${step.message}`)}
            </p>
            <Button variant="outline" onClick={onCancel}>
              {t("Geri dön")}
            </Button>
          </div>
        )}
        {step.kind === "result" && (
          <Result
            result={step.result}
            onDone={(target) => onDone(target, step.project)}
            onCancel={onCancel}
          />
        )}
      </main>
    </div>
  );
}

function Progress({ label, fraction }: { label: string; fraction: number }) {
  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <div className="h-5 overflow-hidden rounded-sm bg-(--mat-edge)">
        <div
          className="h-full bg-primary transition-[width]"
          style={{ width: `${Math.round(fraction * 100)}%` }}
        />
      </div>
      <p className="text-sm" data-testid="import-step">
        {t(label)}… {percent(fraction)}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "Analiz bu cihazda yapılır; dosya hiçbir yere gönderilmez (DWG yalnızca yerel sunucuya).",
        )}
      </p>
    </div>
  );
}

function Result({
  result,
  onDone,
  onCancel,
}: {
  result: FormatResult;
  onDone: (target: "editor" | "viewer") => void;
  onCancel: () => void;
}) {
  return (
    <div className="board board-panel flex flex-col gap-4 p-5" data-testid="import-result">
      <ul className="text-sm">
        {result.lines.map((l) => (
          <li key={l}>{t(l)}</li>
        ))}
      </ul>
      {result.warnings.length > 0 && (
        <ul className="rounded-md bg-note p-2 text-xs text-note-foreground">
          {result.warnings.map((w) => (
            <li key={w}>{t(w)}</li>
          ))}
        </ul>
      )}
      {result.target === "editor" && (
        <p className="text-sm">
          {t(
            "Sonucu 2D editörde kontrol et: sarı duvarlar emin olunmayanlar. Ölçek yanlışsa Kalibre (K) ile bilinen bir ölçüyü işaretle.",
          )}
        </p>
      )}
      <div className="flex gap-2">
        {result.target === "editor" ? (
          <Button onClick={() => onDone("editor")} data-testid="import-open-editor">
            {t("Düzeltmeye geç")}
          </Button>
        ) : (
          <Button onClick={() => onDone("viewer")} data-testid="import-open-viewer">
            {t("3D'de aç")}
          </Button>
        )}
        <Button variant="outline" onClick={onCancel}>
          {t("Vazgeç")}
        </Button>
      </div>
    </div>
  );
}

function Choice({
  title,
  options,
}: {
  title: string;
  options: { id: string; label: string; hint: string; run: () => void }[];
}): ReactNode {
  return (
    <div className="board board-panel flex flex-col gap-4 p-5" data-testid="import-choice">
      <p className="font-semibold">{title}</p>
      {options.map((o, i) => (
        <Button
          key={o.id}
          variant={i === 0 ? "default" : "outline"}
          className="h-auto flex-col items-start gap-0.5 py-3 text-left"
          onClick={o.run}
          data-testid={`choice-${o.id}`}
        >
          <span>{o.label}</span>
          <span className="text-xs font-normal opacity-80">{o.hint}</span>
        </Button>
      ))}
    </div>
  );
}

function PdfPagePicker({ doc, onPick }: { doc: PdfDoc; onPick: (page: number) => void }) {
  const [thumbs, setThumbs] = useState<(string | null)[]>(() => Array(doc.numPages).fill(null));
  useEffect(() => {
    let live = true;
    void (async () => {
      for (let i = 1; i <= Math.min(doc.numPages, 24); i++) {
        const url = await pdfThumbnail(doc, i).catch(() => null);
        if (!live) return;
        setThumbs((t) => t.map((v, j) => (j === i - 1 ? url : v)));
      }
    })();
    return () => {
      live = false;
    };
  }, [doc]);
  return (
    <div className="board board-panel flex flex-col gap-4 p-5" data-testid="pdf-pages">
      <p className="font-semibold">{t(`Planın olduğu sayfayı seç (${doc.numPages} sayfa)`)}</p>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {thumbs.map((url, i) => (
          <button
            key={i}
            type="button"
            className="flex flex-col items-center gap-1 rounded-md border p-2 hover:bg-muted"
            onClick={() => onPick(i + 1)}
            data-testid={`pdf-page-${i + 1}`}
          >
            {url ? (
              <img src={url} alt={t(`Sayfa ${i + 1}`)} className="max-h-32 object-contain" />
            ) : (
              <span className="flex h-24 items-center text-xs text-muted-foreground">…</span>
            )}
            <span className="text-xs">{t(`Sayfa ${i + 1}`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const UNITS = [
  { v: 1000, label: "Milimetre (mm)" },
  { v: 100, label: "Santimetre (cm)" },
  { v: 1, label: "Metre (m)" },
];

/** "Bu katman nedir?" (doc §4.3): role per layer and the drawing unit, then analysis. */
function DxfLayerMapper({
  dxf,
  onContinue,
  onCancel,
}: {
  dxf: DxfFile;
  onContinue: (roles: Record<string, LayerRole>, unitsPerMetre: number) => void;
  onCancel: () => void;
}) {
  const [roles, setRoles] = useState<Record<string, LayerRole>>(() => resolveRoles(dxf.layers));
  const [units, setUnits] = useState(dxf.units.unitsPerMetre);
  const unknown = dxf.layers.filter((l) => l.role === null).length;
  const hasWall = Object.values(roles).includes("wall");
  return (
    <div className="board board-panel flex flex-col gap-4 p-5" data-testid="dxf-layers">
      <p className="font-semibold">{t("Bu katman nedir?")}</p>
      <p className="text-sm text-muted-foreground">
        {unknown
          ? t(`${unknown} katman tanınmadı; duvar, kapı, pencere veya yazı olanları seç.`)
          : t("Katmanlar isimlerinden tanındı; gerekirse düzelt.")}
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1">{t("Katman")}</th>
            <th className="py-1">{t("Öğe")}</th>
            <th className="py-1">{t("Anlamı")}</th>
          </tr>
        </thead>
        <tbody>
          {dxf.layers.map((l) => (
            <tr key={l.name} className="border-t">
              <td className="py-1.5 font-medium">{l.name}</td>
              <td className="py-1">{l.count}</td>
              <td className="py-1">
                <select
                  className="rounded-md border border-input bg-background px-1.5 py-1"
                  value={roles[l.name]}
                  aria-label={t(`${l.name} katmanı`)}
                  data-testid={`layer-${l.name}`}
                  onChange={(e) => setRoles({ ...roles, [l.name]: e.target.value as LayerRole })}
                >
                  {(Object.keys(ROLE_TR) as LayerRole[]).map((r) => (
                    <option key={r} value={r}>
                      {t(ROLE_TR[r])}
                    </option>
                  ))}
                </select>
                {l.role === null && (
                  <span className="ml-2 text-xs font-semibold text-note-foreground">
                    {t("tanınmadı")}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        {t("Çizim birimi:")}
        <select
          className="rounded-md border border-input bg-background px-1.5 py-1"
          value={units}
          data-testid="dxf-units"
          onChange={(e) => setUnits(Number(e.target.value))}
        >
          {UNITS.map((u) => (
            <option key={u.v} value={u.v}>
              {t(u.label)}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground">
          {dxf.units.guessed
            ? t("Dosyada birim yok; çizim boyutundan tahmin edildi, kontrol et.")
            : t("Dosyadaki $INSUNITS değerinden.")}
        </span>
      </label>
      {!hasWall && (
        <p className="text-sm text-destructive" role="alert">
          {t("En az bir katmanı Duvar olarak işaretle.")}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          disabled={!hasWall}
          onClick={() => onContinue(roles, units)}
          data-testid="dxf-continue"
        >
          {t("Analiz et")}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {t("Vazgeç")}
        </Button>
      </div>
    </div>
  );
}
