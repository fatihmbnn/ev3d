import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TextureSetInfo } from "../viewer/house/textureLibrary";
import { loadCatalog, type Catalog } from "./catalog";
import { t } from "@/i18n";

/** "Lisanslar": source, authors and license of every model and texture (doc §9). */
export function LicensesDialog({ onClose }: { onClose: () => void }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [textures, setTextures] = useState<Record<string, TextureSetInfo> | null>(null);
  useEffect(() => {
    void loadCatalog().then(setCatalog);
    void fetch("/assets/textures/materials.json")
      .then((r) => r.json() as Promise<Record<string, TextureSetInfo>>)
      .then(setTextures);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-mat/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="licenses-title"
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col board board-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id="licenses-title" className="font-display text-2xl leading-none font-extrabold">
            {t("Lisanslar")}
          </h2>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t("Kapat")}
          </Button>
        </div>
        <div className="overflow-y-auto px-4 py-3 text-sm">
          <p className="mb-3 text-muted-foreground">
            {t(
              "Tüm 3D modeller ve dokular CC0 (kamu malı) lisanslıdır; atıf zorunlu değildir, yine de kaynakları aşağıda listeliyoruz.",
            )}
          </p>
          <h3 className="mb-1 font-medium">{t("Eşya modelleri")}</h3>
          <table className="mb-4 w-full text-xs">
            <tbody>
              {catalog?.items.map((i) => (
                <tr key={i.id} className="border-b last:border-0">
                  <td className="py-1 pr-2">{t(i.name)}</td>
                  <td className="py-1 pr-2 text-muted-foreground">{i.authors.join(", ")}</td>
                  <td className="py-1 pr-2">{i.license}</td>
                  <td className="py-1">
                    {i.source.startsWith("http") ? (
                      <a href={i.source} target="_blank" rel="noreferrer" className="underline">
                        Poly Haven
                      </a>
                    ) : (
                      t("EV3D (Blender ile üretildi)")
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="mb-1 font-medium">{t("Zemin ve duvar dokuları")}</h3>
          <table className="w-full text-xs">
            <tbody>
              {textures &&
                Object.entries(textures).map(([id, x]) => (
                  <tr key={id} className="border-b last:border-0">
                    <td className="py-1 pr-2">{t(x.title)}</td>
                    <td className="py-1 pr-2 text-muted-foreground">{x.authors.join(", ")}</td>
                    <td className="py-1 pr-2">{x.license}</td>
                    <td className="py-1">
                      <a href={x.source} target="_blank" rel="noreferrer" className="underline">
                        Poly Haven
                      </a>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
