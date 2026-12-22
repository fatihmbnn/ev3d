import {
  cropRGBA,
  mergeTileTexts,
  parseVlmTexts,
  planTiles,
  ROOM_NAME_PROMPT,
  ROOM_NAME_SCHEMA,
  roomNameText,
  type RoomCrop,
  VLM_PROMPT,
  VLM_SCHEMA,
  type OcrText,
  type RGBAImage,
} from "@ev3d/importers";

/**
 * Local vision model (Ollama on this computer, through the local API): reads the small text of
 * CAD plans that Tesseract misses. Optional: when Ollama or the model is missing it reports
 * "unavailable" and the import goes on with Tesseract alone.
 */

export interface VlmStatus {
  available: boolean;
  model: string | null;
}

// Instruct (non-thinking) models first: thinking variants spend minutes per tile reasoning.
const PREFERRED = [
  "qwen3-vl:4b-instruct",
  "qwen3-vl:8b-instruct",
  "qwen2.5vl:7b",
  "qwen2.5vl:3b",
  "qwen3-vl:4b",
  "qwen3-vl:8b",
];

export async function vlmStatus(): Promise<VlmStatus> {
  try {
    const res = await fetch("/api/vlm/status", { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { available: false, model: null };
    const s = (await res.json()) as { available: boolean; models: string[] };
    const model = PREFERRED.find((m) => s.models.includes(m)) ?? null;
    return { available: s.available && model !== null, model };
  } catch {
    return { available: false, model: null };
  }
}

/** Tile → PNG base64 (no data: prefix), enlarged `scale` times with smoothing. */
async function tileBase64(img: RGBAImage, scale: number): Promise<string> {
  const src = new OffscreenCanvas(img.width, img.height);
  src
    .getContext("2d")!
    .putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const dst = new OffscreenCanvas(Math.round(img.width * scale), Math.round(img.height * scale));
  const ctx = dst.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, dst.width, dst.height);
  const blob = await dst.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Every text of the plan with its box (pixels of `img`) and the number of tiles that could not
 * be read. A tile that fails (timeout on a busy computer) is tried once more at the end. Tiles are sized so that the model sees
 * small text at ≥ 2× (`textScale`); progress goes from 0 to 1 over the tiles.
 */
export async function recognizeWithVlm(
  img: RGBAImage,
  model: string,
  onProgress: (fraction: number) => void = () => {},
  opts: { tile?: number; textScale?: number } = {},
): Promise<{ texts: OcrText[]; failedTiles: number }> {
  const scale = opts.textScale ?? (Math.max(img.width, img.height) < 2400 ? 2 : 1);
  const size = Math.round((opts.tile ?? 1000) / scale);
  // Generous overlap: a label block cut by a tile edge is read whole in the neighbouring tile.
  const tiles = planTiles(img.width, img.height, size, 0.3);
  const lists: OcrText[][] = [];
  const queue = tiles.map((tile) => ({ tile, retry: false }));
  let failures = 0;
  let done = 0;
  for (let i = 0; i < queue.length; i++) {
    const { tile: t, retry } = queue[i]!;
    try {
      const image = await tileBase64(cropRGBA(img, t), scale);
      const res = await fetch("/api/vlm/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(150_000),
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: VLM_PROMPT, images: [image] }],
          format: VLM_SCHEMA,
          think: false,
          // A tile holds a few dozen short lines; the cap stops a model stuck repeating itself.
          options: { temperature: 0, num_ctx: 8192, num_predict: 1500, repeat_penalty: 1.1 },
          keep_alive: "10m",
        }),
      });
      if (!res.ok) throw new Error(`VLM ${res.status}`);
      const data = (await res.json()) as { message?: { content?: string } };
      lists.push(parseVlmTexts(data.message?.content ?? "", t));
    } catch {
      // One unreadable tile does not lose the others.
      if (retry) failures++;
      else queue.push({ tile: t, retry: true });
      // Nothing works at all (server gone): do not run through every tile twice.
      if (i + 1 === tiles.length && !lists.length) throw new Error("VLM: no tile could be read");
      if (!retry) continue;
    }
    onProgress(++done / tiles.length);
  }
  return { texts: mergeTileTexts(lists), failedTiles: failures };
}

/**
 * Second pass for rooms the plan read left unnamed: each room is cut out of `img` (crops are
 * in the analysis frame, `img` is `up` times smaller) and the model is asked for its name only.
 * Returns one text per answered room, at the room's centre (analysis frame).
 */
export async function nameRoomsWithVlm(
  img: RGBAImage,
  up: number,
  model: string,
  crops: readonly RoomCrop[],
  onProgress: (fraction: number) => void = () => {},
): Promise<OcrText[]> {
  const out: OcrText[] = [];
  for (let i = 0; i < crops.length; i++) {
    const c = crops[i]!;
    const t = {
      x: Math.floor(c.tile.x / up),
      y: Math.floor(c.tile.y / up),
      width: Math.max(
        1,
        Math.min(img.width - Math.floor(c.tile.x / up), Math.ceil(c.tile.width / up)),
      ),
      height: Math.max(
        1,
        Math.min(img.height - Math.floor(c.tile.y / up), Math.ceil(c.tile.height / up)),
      ),
    };
    // About 500 px on the long side: tiny labels become legible.
    const scale = Math.min(10, Math.max(2, 500 / Math.max(t.width, t.height)));
    try {
      const res = await fetch("/api/vlm/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: ROOM_NAME_PROMPT,
              images: [await tileBase64(cropRGBA(img, t), scale)],
            },
          ],
          format: ROOM_NAME_SCHEMA,
          think: false,
          options: { temperature: 0, num_ctx: 4096, num_predict: 60 },
          keep_alive: "10m",
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { message?: { content?: string } };
        const text = roomNameText(data.message?.content ?? "", c);
        if (text) out.push(text);
      }
    } catch {
      // A room the model cannot read keeps its generic name.
    }
    onProgress((i + 1) / crops.length);
  }
  return out;
}
