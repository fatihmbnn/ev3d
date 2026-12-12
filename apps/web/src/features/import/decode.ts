import type { RGBAImage } from "@ev3d/importers";

/** Largest side analysed; bigger photos are scaled down first (memory, speed). */
export const MAX_SIDE = 4000;

export const ACCEPTED_IMAGES = ".png,.jpg,.jpeg,.webp,.heic,.heif";

const isHeic = (file: File) => /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);

/** Image file (PNG/JPG/WebP/HEIC) → RGBA pixels. */
export async function decodeImageFile(file: File): Promise<RGBAImage> {
  let blob: Blob = file;
  if (isHeic(file)) {
    const { default: heic2any } = await import("heic2any");
    const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
    blob = Array.isArray(out) ? out[0]! : out;
  }
  const bitmap = await createImageBitmap(blob);
  const f = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * f);
  const height = Math.round(bitmap.height * f);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** RGBA pixels → JPEG data URL (editor underlay), optionally scaled down. */
export async function toDataUrl(img: RGBAImage, quality = 0.85, scale = 1): Promise<string> {
  const src = new OffscreenCanvas(img.width, img.height);
  src
    .getContext("2d")!
    .putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(img.width * scale)),
    Math.max(1, Math.round(img.height * scale)),
  );
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
