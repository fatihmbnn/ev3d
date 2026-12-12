import { useFrame } from "@react-three/fiber";
import { AgXToneMapping } from "three";
import { useViewerStore } from "@/store/viewerStore";
import { useCapture } from "./captureFrame";

/** Mounted in the Canvas only while a capture is pending (any priority > 0 stops R3F's render). */
export function CaptureHook() {
  const job = useCapture((s) => s.job);
  return job ? <CaptureFrame /> : null;
}

function CaptureFrame() {
  useFrame((state) => {
    const job = useCapture.getState().job;
    if (!job) return;
    // Without the composer nothing else draws this frame. The renderer then tone maps itself
    // (AgX), so this render uses the compiled materials.
    if (!useViewerStore.getState().effects) {
      const tm = state.gl.toneMapping;
      state.gl.toneMapping = AgXToneMapping;
      state.gl.render(state.scene, state.camera);
      state.gl.toneMapping = tm;
    }
    if (job.wait > 0 || (job.dpr !== null && state.gl.getPixelRatio() !== job.dpr)) {
      job.wait--;
      state.invalidate();
      return;
    }
    useCapture.setState({ job: null });
    job.read(state.gl.domElement);
    if (job.dpr !== null) state.setDpr(job.restoreDpr);
    state.invalidate();
  }, 2);
  return null;
}
