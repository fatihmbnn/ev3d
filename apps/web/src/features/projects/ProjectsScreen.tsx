import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/features/export/download";
import { projectFileBlob } from "@/features/export/exporters";
import { pruneModels } from "@/features/model/modelStore";
import { projectFileName, PROJECT_FILE_EXT } from "./fileFormat";
import { importProjectFile } from "./importProjectFile";
import type { ProjectMeta } from "./repo";
import { currentProjectId, projects, setCurrentProject } from "./store";
import { planThumbnail } from "./thumbnail";
import { LangSwitch } from "@/i18n/LangSwitch";
import { locale, t } from "@/i18n";

interface Props {
  onOpen: (id: string, target: "viewer" | "editor") => void;
  onNew: () => void;
  onHome: () => void;
}

const formatDate = (ms: number) =>
  new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(ms);

/** "Projelerim" (doc §10): saved projects with a thumbnail, newest first. */
export function ProjectsScreen({ onOpen, onNew, onHome }: Props) {
  const [list, setList] = useState<ProjectMeta[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const refresh = () => projects.list().then(setList);
  useEffect(() => {
    void refresh();
  }, []);

  const act = async (job: () => Promise<unknown>, done?: string) => {
    try {
      await job();
      if (done) setMessage({ text: done });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), error: true });
    }
    await refresh();
  };

  const openFile = (file: File) =>
    act(async () => {
      const { id, notes } = await importProjectFile(file);
      if (notes.length) setMessage({ text: notes.map(t).join(" ") });
      onOpen(id, "viewer");
    });

  const remove = (id: string) =>
    act(async () => {
      await projects.remove(id);
      if (currentProjectId() === id) setCurrentProject(null);
      await pruneModels(await projects.modelKeys());
      setDeleting(null);
    }, "Proje silindi.");

  const download = (meta: ProjectMeta) =>
    act(async () => {
      const p = await projects.get(meta.id);
      if (!p) throw new Error("Proje okunamadı.");
      downloadBlob(await projectFileBlob(p.plan, p.view), projectFileName(p.meta.name));
    });

  return (
    <div className="mat mat-surface flex min-h-dvh flex-col text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-4 px-5 pt-5 sm:px-10 sm:pt-7">
        <div className="flex items-baseline gap-3">
          <button type="button" onClick={onHome} className="wordmark">
            EV3D
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => input.current?.click()}>
            {t(`Dosyadan aç (${PROJECT_FILE_EXT})`)}
          </Button>
          <input
            ref={input}
            type="file"
            accept={`${PROJECT_FILE_EXT},application/json`}
            className="hidden"
            data-testid="project-file-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void openFile(f);
            }}
          />
          <Button size="sm" onClick={onNew}>
            {t("Yeni plan")}
          </Button>
          <LangSwitch />
        </div>
      </header>
      <main className="w-full flex-1 px-5 pt-8 pb-12 sm:px-10">
        <h2 className="mb-8 font-display text-6xl leading-none font-extrabold">
          {t("Projelerim")}
        </h2>
        {message && (
          <p
            role={message.error ? "alert" : "status"}
            className={`mb-3 text-sm ${message.error ? "w-fit rounded-md bg-note px-3 py-2 text-note-foreground" : "text-muted-foreground"}`}
          >
            {t(message.text)}
          </p>
        )}
        {list === null && <p className="text-sm text-muted-foreground">{t("Yükleniyor…")}</p>}
        {list?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t(
              "Henüz kayıtlı proje yok. Bir plan yükleyin ya da çizin; değişiklikler otomatik kaydedilir.",
            )}
          </p>
        )}
        <ul
          className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-x-6 gap-y-8"
          data-testid="project-list"
        >
          {list?.map((m) => (
            <li
              key={m.id}
              className="board overflow-hidden rounded-md bg-background text-foreground shadow-[0_5px_0_var(--mat-edge)]"
              data-testid="project-card"
              data-id={m.id}
            >
              <button
                type="button"
                className="block w-full"
                onClick={() => onOpen(m.id, "viewer")}
                aria-label={t(`${m.name} projesini aç`)}
              >
                <ProjectImage meta={m} />
              </button>
              <div className="space-y-2 p-3">
                {renaming === m.id ? (
                  <RenameField
                    name={t(m.name)}
                    onDone={(name) =>
                      void act(async () => {
                        if (name !== null) await projects.rename(m.id, name);
                        setRenaming(null);
                      })
                    }
                  />
                ) : (
                  <p
                    className="truncate font-display text-2xl leading-tight font-bold"
                    title={t(m.name)}
                  >
                    {t(m.name)}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {formatDate(m.updatedAt)} · {t(`${m.stats.rooms} oda`)} ·{" "}
                  {t(`${m.stats.furniture} eşya`)}
                </p>
                {deleting === m.id ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span>{t("Kalıcı olarak silinsin mi?")}</span>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => void remove(m.id)}
                      data-testid="confirm-delete"
                    >
                      {t("Sil")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleting(null)}>
                      {t("Vazgeç")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" onClick={() => onOpen(m.id, "viewer")}>
                      3D
                    </Button>
                    {!m.modelKey && (
                      <Button size="sm" variant="outline" onClick={() => onOpen(m.id, "editor")}>
                        2D
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setRenaming(m.id)}>
                      {t("Adlandır")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void act(
                          () => projects.duplicate(m.id, `${m.name} (kopya)`),
                          "Kopya oluşturuldu.",
                        )
                      }
                    >
                      {t("Kopyala")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void download(m)}
                      data-testid="project-download"
                    >
                      {t("İndir")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleting(m.id)}
                      data-testid="project-delete"
                    >
                      {t("Sil")}
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

function ProjectImage({ meta }: { meta: ProjectMeta }) {
  const [fallback, setFallback] = useState<string | null>(null);
  useEffect(() => {
    if (meta.thumbnail) return;
    let cancelled = false;
    void projects.get(meta.id).then((p) => {
      if (p && !cancelled) setFallback(planThumbnail(p.plan));
    });
    return () => {
      cancelled = true;
    };
  }, [meta]);
  const src = meta.thumbnail ?? fallback;
  return (
    <div className="aspect-[8/5] w-full bg-muted">
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
    </div>
  );
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name);
  return (
    <form
      className="flex gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        // An untouched name stays as it is stored, in whatever language it is shown.
        onDone(value === name ? null : value);
      }}
    >
      <input
        autoFocus
        aria-label={t("Proje adı")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onDone(null)}
        className="min-w-0 flex-1 rounded-md border border-input px-2 py-1 text-sm"
      />
      <Button size="sm" type="submit">
        {t("Tamam")}
      </Button>
    </form>
  );
}
