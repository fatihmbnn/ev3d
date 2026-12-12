import { maskFromOutput, ML_SIZE, modelInput, type Raster } from "@ev3d/importers";

/** Served from public/models (tools/ml/export_onnx.py), never committed. */
export const MODEL_URL = "/models/wall-seg-int8.onnx";
/** Absolute URL: inside workers relative paths have no reliable base. */
const abs = (p: string) => new URL(p, self.location.origin).href;
const CACHE = "ev3d-models-v1";

/** Model bytes from Cache Storage, downloaded once; null when the file is not there. */
async function modelBytes(url: string): Promise<ArrayBuffer | null> {
  const cache = "caches" in self ? await caches.open(CACHE) : null;
  const hit = await cache?.match(abs(url));
  if (hit) return hit.arrayBuffer();
  const res = await fetch(abs(url));
  // Vite answers unknown paths with index.html: only accept a real binary.
  if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) return null;
  await cache?.put(abs(url), res.clone());
  return res.arrayBuffer();
}

type Session = import("onnxruntime-web").InferenceSession;
let session: Promise<Session | null> | null = null;

async function createSession(url: string): Promise<Session | null> {
  const bytes = await modelBytes(url);
  if (!bytes) return null;
  const ort = await import("onnxruntime-web");
  ort.env.wasm.wasmPaths = abs("/ort/");
  // WASM threads hang when ORT itself runs inside a worker (seen with onnxruntime-web 1.31 in
  // Chrome; also with proxy: true). One thread in the analysis worker keeps the UI responsive.
  ort.env.wasm.numThreads = 1;
  return ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
}

/** Wall mask from the ONNX model (in a worker), or null when the model is unavailable. */
export async function segmentWalls(gray: Raster, url = MODEL_URL): Promise<Raster | null> {
  session ??= createSession(url).catch((e: unknown) => {
    session = null;
    throw e;
  });
  const s = await session;
  if (!s) return null;
  const ort = await import("onnxruntime-web");
  const lb = modelInput(gray, ML_SIZE);
  const input = new ort.Tensor("float32", lb.data, [1, 3, ML_SIZE, ML_SIZE]);
  const out = await s.run({ [s.inputNames[0]!]: input });
  const prob = out[s.outputNames[0]!]!.data as Float32Array;
  return maskFromOutput(prob, lb, gray.width, gray.height);
}
