/** MP4 plays everywhere (phones, messengers); browsers without an H.264 encoder write WebM. */
const TYPES = [
  "video/mp4;codecs=avc1.640033",
  "video/mp4;codecs=avc1.4D0033",
  "video/mp4;codecs=avc1.42E01F",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

export const pickVideoType = (supported: (type: string) => boolean): string | null =>
  TYPES.find(supported) ?? null;

/** Pixel ratio that gives a full HD picture, within what the GPU can draw in time. */
export const videoDpr = (cssHeight: number, dpr: number) =>
  Math.min(2, Math.max(dpr, 1080 / Math.max(cssHeight, 1)));

/** Bits per second for a sharp picture at 60 frames per second. */
export const videoBitrate = (pixels: number) =>
  Math.round(Math.min(20e6, Math.max(4e6, pixels * 60 * 0.09)));
