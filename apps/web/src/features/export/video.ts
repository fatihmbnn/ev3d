import type { Plan } from "@ev3d/plan-core";
import { create } from "zustand";
import { projectFileName } from "@/features/projects/fileFormat";
import { playBuildup, stopShow, watchShow } from "@/features/viewer/buildup/buildup";
import { playTour } from "@/features/viewer/tour/tour";
import { useViewerStore, type Show } from "@/store/viewerStore";
import { downloadBlob } from "./download";
import { pickVideoType, videoBitrate, videoDpr } from "./videoFormat";

/** Recording of a show; progress is null when nothing is recorded. */
export const useVideo = create<{ progress: number | null; error: string | null }>(() => ({
  progress: null,
  error: null,
}));

const NAMES: Record<Show, string> = { buildup: "kurulum", tour: "oda-turu" };

/**
 * Plays a show and records the canvas meanwhile; the file is downloaded at the end. Skipping the
 * show throws the recording away. Everything stays in the browser.
 */
export async function recordShow(kind: Show, plan: Plan): Promise<void> {
  const store = useViewerStore.getState();
  const canvas = store.canvas;
  if (!canvas || store.show || store.photo || useVideo.getState().progress !== null) return;
  const type =
    typeof MediaRecorder === "undefined" || !canvas.captureStream
      ? null
      : pickVideoType((t) => MediaRecorder.isTypeSupported(t));
  if (!type) return useVideo.setState({ error: "Bu tarayıcı video kaydedemiyor." });

  useVideo.setState({ progress: 0, error: null });
  const dpr = store.rig?.three().viewport.dpr ?? 1;
  useViewerStore.setState({ videoDpr: videoDpr(canvas.clientHeight, dpr) });
  const chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  // Nothing is drawn in a hidden tab; the video goes on when the user comes back.
  const onVisibility = () => {
    if (!recorder || recorder.state === "inactive") return;
    if (document.hidden) recorder.pause();
    else recorder.resume();
  };
  const cleanUp = () => {
    document.removeEventListener("visibilitychange", onVisibility);
    recorder?.stream.getTracks().forEach((t) => t.stop());
    useViewerStore.setState({ videoDpr: null });
    useVideo.setState({ progress: null });
  };
  const fail = (error: string) => {
    watchShow(null);
    cleanUp();
    useVideo.setState({ error });
  };

  watchShow({
    started: () => {
      recorder = new MediaRecorder(canvas.captureStream(60), {
        mimeType: type,
        videoBitsPerSecond: videoBitrate(canvas.width * canvas.height),
      });
      recorder.ondataavailable = (e) => void (e.data.size && chunks.push(e.data));
      recorder.onerror = () => {
        fail("Video kaydedilemedi.");
        stopShow();
      };
      document.addEventListener("visibilitychange", onVisibility);
      recorder.start(1000);
    },
    progress: (share) => {
      const old = useVideo.getState().progress ?? 0;
      if (share - old >= 0.01) useVideo.setState({ progress: share });
    },
    ended: (finished) => {
      watchShow(null);
      const r = recorder;
      if (!r || r.state === "inactive") return cleanUp();
      r.onstop = () => {
        if (finished) {
          const ext = type.startsWith("video/mp4") ? ".mp4" : ".webm";
          const blob = new Blob(chunks, { type: type.split(";")[0] });
          downloadBlob(blob, projectFileName(`${plan.name}-${NAMES[kind]}`, ext));
        }
        cleanUp();
      };
      r.stop();
    },
  });

  if (kind === "buildup") playBuildup();
  else if (!(await playTour(plan.floors[0]!))) fail("Bu planda gezilecek oda bulunamadı.");
}
