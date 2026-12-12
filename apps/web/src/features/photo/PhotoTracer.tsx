import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { NoBlending, type Light } from "three";
import type { WebGLPathTracer } from "three-gpu-pathtracer";
import { useFurnitureStore } from "@/features/furniture/furnitureStore";
import {
  expandInstances,
  floatGeometries,
  hideHelpers,
  splitMultiMaterial,
} from "./expandInstances";
import { usePhotoStore } from "./photoStore";

/** Smart denoise settings (glslSmartDeNoise): kernel radius = sigma × kSigma pixels. */
const DENOISE = { sigma: 3, kSigma: 1.5, threshold: 0.07 };

/** Lights at zero intensity (lamps by day) would still be sampled and add noise. */
function hideDarkLights(root: import("three").Object3D): () => void {
  const hidden: Light[] = [];
  root.traverseVisible((o) => {
    const l = o as Light;
    if (l.isLight && l.intensity <= 0) {
      l.visible = false;
      hidden.push(l);
    }
  });
  return () => {
    for (const l of hidden) l.visible = true;
  };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

/** Canvas image as PNG; must run right after drawing (the drawing buffer is not preserved). */
const canvasPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));

/**
 * Photo mode (doc §8.6): path traces the scene as it is (camera, sun, lamps, HDRI) with
 * three-gpu-pathtracer until the target sample count, then keeps the image on the canvas.
 * Mounted inside the Canvas in place of the post-processing effects.
 */
export default function PhotoTracer() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const tracer = useRef<WebGLPathTracer | null>(null);
  const started = useRef(0);
  const capturing = useRef(false);

  useEffect(() => {
    const store = usePhotoStore.getState();
    store.reset();
    useFurnitureStore.getState().select(null);
    let cancelled = false;
    const undo: (() => void)[] = [];
    void (async () => {
      try {
        // Let the selection outline unmount before the scene is captured.
        await nextFrame();
        const [{ WebGLPathTracer, DenoiseMaterial }, { FullScreenQuad }] = await Promise.all([
          import("three-gpu-pathtracer"),
          import("three/examples/jsm/postprocessing/Pass.js"),
        ]);
        if (cancelled) return;
        const root = scene.getObjectByName("ev3d-export") ?? scene;
        undo.push(expandInstances(root));
        undo.push(hideHelpers(scene));
        undo.push(splitMultiMaterial(scene));
        undo.push(hideDarkLights(scene));
        undo.push(floatGeometries(scene));
        const pt = new WebGLPathTracer(gl);
        const opts = import.meta.env.DEV
          ? ((window as unknown as { __ev3dPhotoOptions?: (pt: WebGLPathTracer) => void })
              .__ev3dPhotoOptions ?? null)
          : null;
        pt.renderDelay = 0;
        pt.fadeDuration = 0;
        pt.minSamples = 1;
        pt.dynamicLowRes = true;
        pt.lowResScale = 0.25;
        pt.bounces = 6;
        pt.transmissiveBounces = 6;
        // Blurs glossy paths seen through rough ones: removes most fireflies (parquet, tiles).
        pt.filterGlossyFactor = 0.5;
        // One sample of the whole image per frame; above ~2 MP, 2×2 tiles keep each frame short
        // enough for the GPU watchdog.
        const px = gl.domElement.width * gl.domElement.height;
        pt.tiles.set(px > 2_000_000 ? 2 : 1, px > 2_000_000 ? 2 : 1);
        // Edge-aware smoothing of the accumulated image (doc §8.6 "gürültüsüz"): removes the
        // remaining grain on flat walls without blurring edges or texture detail.
        const denoise = new FullScreenQuad(new DenoiseMaterial({ blending: NoBlending }));
        const dm = denoise.material as InstanceType<typeof DenoiseMaterial>;
        dm.sigma = DENOISE.sigma;
        dm.kSigma = DENOISE.kSigma;
        dm.threshold = DENOISE.threshold;
        pt.renderToCanvasCallback = (target, renderer) => {
          dm.map = target.texture;
          const autoClear = renderer.autoClear;
          renderer.autoClear = false;
          denoise.render(renderer);
          renderer.autoClear = autoClear;
        };
        undo.push(() => {
          denoise.dispose();
          dm.dispose();
        });
        opts?.(pt);
        // The BVH is built on the main thread (a second or two for a furnished flat); the
        // async variant needs a BVH worker, which is not worth a separate bundle for one photo.
        await nextFrame();
        pt.setScene(scene, camera);
        if (cancelled) {
          pt.dispose();
          return;
        }
        tracer.current = pt;
        if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__ev3dTracer = pt;
        usePhotoStore.getState().set({ status: "compiling" });
      } catch (e) {
        if (!cancelled) usePhotoStore.getState().set({ status: "error", message: message(e) });
      }
    })();
    return () => {
      cancelled = true;
      tracer.current?.dispose();
      tracer.current = null;
      for (const f of undo.reverse()) f();
    };
  }, [gl, scene, camera]);

  // A resized canvas restarts the samples at the new size.
  useEffect(() => {
    const pt = tracer.current;
    if (!pt) return;
    pt.updateCamera();
    pt.reset();
    usePhotoStore.getState().set({ status: "compiling", samples: 0, result: null, snapshots: {} });
  }, [size.width, size.height]);

  // Priority 1: R3F stops its own render; the path tracer draws the canvas.
  useFrame(() => {
    const pt = tracer.current;
    const st = usePhotoStore.getState();
    if (!pt || capturing.current) return;
    if (st.status === "compiling") {
      // The path tracing shader compiles in the background (KHR_parallel_shader_compile); the
      // tracer shows the rasterized scene meanwhile. On Windows (ANGLE/D3D) the first compile
      // takes a minute or two; the browser caches it for later photos.
      pt.renderSample();
      // `isCompiling` is missing from the 0.0.28 typings.
      if (!(pt as unknown as { isCompiling: boolean }).isCompiling) {
        started.current = performance.now();
        st.set({ status: "rendering" });
      }
      return;
    }
    if (st.status !== "rendering") return;
    pt.renderSample();
    const samples = Math.floor(pt.samples);
    const elapsed = performance.now() - started.current;
    if (samples !== st.samples) st.set({ samples, elapsed });

    const snap = st.snapshotAt.find((n) => samples >= n && !st.snapshots[n]);
    const done = samples >= st.target;
    if (snap === undefined && !done) return;
    // Read the canvas in this frame, right after it was drawn.
    capturing.current = true;
    void canvasPng(gl.domElement).then((blob) => {
      capturing.current = false;
      if (!blob) return;
      const now = usePhotoStore.getState();
      if (snap !== undefined) now.set({ snapshots: { ...now.snapshots, [snap]: blob } });
      if (done) now.set({ status: "done", result: blob, samples, elapsed });
    });
  }, 1);

  return null;
}
