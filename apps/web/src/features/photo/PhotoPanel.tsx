import { Button } from "@/components/ui/button";
import { projectFileName } from "@/features/projects/fileFormat";
import { useViewerStore } from "@/store/viewerStore";
import { downloadBlob } from "@/features/export/download";
import { usePhotoStore } from "./photoStore";
import { t } from "@/i18n";

/** Progress and download of the path-traced photo, over the canvas. */
export function PhotoPanel({ name }: { name: string }) {
  const { status, samples, target, elapsed, result, message } = usePhotoStore();
  const close = () => useViewerStore.getState().setPhoto(false);
  const pct = Math.min(100, Math.round((samples / target) * 100));
  return (
    <div
      className="board-panel absolute top-3 right-3 w-80 space-y-3 p-4 text-sm"
      data-testid="photo-panel"
      data-status={status}
      data-samples={samples}
    >
      <p className="font-display text-2xl leading-none font-extrabold">{t("Fotoğraf modu")}</p>
      {status === "preparing" && (
        <p className="text-muted-foreground">{t("Sahne hazırlanıyor…")}</p>
      )}
      {status === "compiling" && (
        <p className="text-muted-foreground">
          {t(
            "Işık hesaplayıcı hazırlanıyor… İlk fotoğrafta 1–2 dakika sürebilir, sonrakiler hızlıdır.",
          )}
        </p>
      )}
      {(status === "rendering" || status === "done") && (
        <>
          <div className="h-3 overflow-hidden rounded-sm bg-muted" aria-hidden>
            <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-muted-foreground" role="status">
            {t(`${samples} / ${target} örnek · ${Math.round(elapsed / 1000)} sn`)}
            {status === "done" && t(" · hazır")}
          </p>
        </>
      )}
      {status === "error" && (
        <p className="text-destructive" role="alert">
          {t(`Fotoğraf oluşturulamadı: ${message ?? ""}`)}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("Kamera bu modda sabit. Başka bir açı için kapatıp kamerayı ayarlayın.")}
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!result}
          onClick={() => result && downloadBlob(result, projectFileName(name, "-foto.png"))}
          data-testid="photo-download"
        >
          {t("PNG indir")}
        </Button>
        <Button size="sm" variant="outline" onClick={close} data-testid="photo-close">
          {t("Kapat")}
        </Button>
      </div>
    </div>
  );
}
