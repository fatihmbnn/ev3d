import { Button } from "@/components/ui/button";
import { projectFileName } from "@/features/projects/fileFormat";
import { useViewerStore } from "@/store/viewerStore";
import { downloadBlob } from "@/features/export/download";
import { usePhotoStore } from "./photoStore";

/** Progress and download of the path-traced photo, over the canvas. */
export function PhotoPanel({ name }: { name: string }) {
  const { status, samples, target, elapsed, result, message } = usePhotoStore();
  const close = () => useViewerStore.getState().setPhoto(false);
  const pct = Math.min(100, Math.round((samples / target) * 100));
  return (
    <div
      className="absolute top-2 right-2 w-72 space-y-2 rounded-md border bg-background/95 p-3 text-sm shadow"
      data-testid="photo-panel"
      data-status={status}
      data-samples={samples}
    >
      <p className="font-medium">Fotoğraf modu</p>
      {status === "preparing" && <p className="text-muted-foreground">Sahne hazırlanıyor…</p>}
      {status === "compiling" && (
        <p className="text-muted-foreground">
          Işık hesaplayıcı hazırlanıyor… İlk fotoğrafta 1–2 dakika sürebilir, sonrakiler hızlıdır.
        </p>
      )}
      {(status === "rendering" || status === "done") && (
        <>
          <div className="h-2 overflow-hidden rounded bg-muted" aria-hidden>
            <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-muted-foreground" role="status">
            {samples} / {target} örnek · {Math.round(elapsed / 1000)} sn
            {status === "done" && " · hazır"}
          </p>
        </>
      )}
      {status === "error" && (
        <p className="text-destructive" role="alert">
          Fotoğraf oluşturulamadı: {message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Kamera bu modda sabit. Başka bir açı için kapatıp kamerayı ayarlayın.
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!result}
          onClick={() => result && downloadBlob(result, projectFileName(name, "-foto.png"))}
          data-testid="photo-download"
        >
          PNG indir
        </Button>
        <Button size="sm" variant="outline" onClick={close} data-testid="photo-close">
          Kapat
        </Button>
      </div>
    </div>
  );
}
