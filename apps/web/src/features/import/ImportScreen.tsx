import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { saveDraft } from "@/features/plan-editor/model/draft";
import { importImageFile, type ImportResult } from "./importImage";

interface Props {
  file: File;
  onDone: () => void;
  onCancel: () => void;
}

const CHANNEL: Record<string, string> = {
  ok: "çalıştı",
  off: "kapalı",
  unavailable: "model yok",
  failed: "hata",
};
const SCALE: Record<string, string> = {
  dimensions: "ölçü yazılarından",
  doors: "kapı genişliğinden",
  thickness: "duvar kalınlığından",
};

/** Analysis progress (doc §6.1: "Duvarlar bulunuyor… %40"), then hand-off to the editor. */
export function ImportScreen({ file, onDone, onCancel }: Props) {
  const [step, setStep] = useState("Başlıyor");
  const [fraction, setFraction] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    importImageFile(file, (s, f) => {
      setStep(s);
      setFraction(f);
    })
      .then((r) => {
        saveDraft(r.plan);
        setResult(r);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [file]);

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="border-b px-4 py-2">
        <h1 className="text-lg font-semibold">EV3D</h1>
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 p-6">
        <h2 className="text-xl font-semibold">Plan analiz ediliyor</h2>
        <p className="truncate text-sm text-muted-foreground">{file.name}</p>
        {!result && !error && (
          <div className="flex flex-col gap-2" role="status" aria-live="polite">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${Math.round(fraction * 100)}%` }}
              />
            </div>
            <p className="text-sm" data-testid="import-step">
              {step}… %{Math.round(fraction * 100)}
            </p>
            <p className="text-xs text-muted-foreground">
              Analiz bu cihazda yapılır; dosya hiçbir yere gönderilmez.
            </p>
          </div>
        )}
        {error && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-destructive" role="alert">
              Analiz başarısız: {error}
            </p>
            <Button variant="outline" onClick={onCancel}>
              Geri dön
            </Button>
          </div>
        )}
        {result && (
          <div className="flex flex-col gap-3" data-testid="import-result">
            <ul className="text-sm">
              <li>
                {result.report.walls} duvar, {result.plan.floors[0]!.openings.length} kapı/pencere,{" "}
                {result.plan.floors[0]!.rooms.length} oda bulundu ({result.seconds.toFixed(1)} sn).
              </li>
              <li>
                Ölçek {SCALE[result.report.scale.source]}:{" "}
                {result.report.scale.pixelsPerMeter.toFixed(1)} piksel/m
              </li>
              <li className="text-muted-foreground">
                Yapay zekâ: {CHANNEL[result.report.ml]} · OCR: {CHANNEL[result.report.ocr]}
              </li>
            </ul>
            {result.warnings.length > 0 && (
              <ul className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <p className="text-sm">
              Sonucu 2D editörde kontrol et: sarı duvarlar emin olunmayanlar. Ölçek yanlışsa Kalibre
              (K) ile bilinen bir ölçüyü işaretle.
            </p>
            <div className="flex gap-2">
              <Button onClick={onDone} data-testid="import-open-editor">
                Düzeltmeye geç
              </Button>
              <Button variant="outline" onClick={onCancel}>
                Vazgeç
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
