import { RepeatWrapping, type Texture, type WebGLRenderer } from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

/** Entry of public/assets/textures/materials.json (written by tools/assets/encode_textures.mjs). */
export interface TextureSetInfo {
  maps: { diff: string; nor: string; rough: string };
  /** Real-world size covered by one texture tile, metres. */
  size: { w: number; h: number };
  /** Pattern direction, degrees (herringbone blocks lie at 45° to the walls). */
  rotation?: number;
  source: string;
  title: string;
  authors: string[];
  license: string;
}

export interface TextureSet {
  diff: Texture;
  nor: Texture;
  rough: Texture;
}

const MANIFEST_URL = "/assets/textures/materials.json";
const ANISOTROPY = 8;

let loader: KTX2Loader | null = null;
let maxAnisotropy = 1;
let resolveLoader!: (l: KTX2Loader) => void;
/** Resolves once the renderer exists; materials may request textures before that. */
const loaderReady = new Promise<KTX2Loader>((r) => (resolveLoader = r));
/** Shared KTX2 loader (one transcoder worker pool for textures and furniture models). */
export const ktx2LoaderReady = (): Promise<KTX2Loader> => loaderReady;
let manifest: Promise<Record<string, TextureSetInfo>> | null = null;
const sets = new Map<string, Promise<TextureSet | null>>();

/** Must be called once with the renderer before textures can load (detects GPU formats). */
export function initTextureLibrary(gl: WebGLRenderer) {
  if (loader) return;
  loader = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(gl);
  maxAnisotropy = gl.capabilities.getMaxAnisotropy();
  resolveLoader(loader);
}

function getManifest() {
  manifest ??= fetch(MANIFEST_URL).then((r) => {
    if (!r.ok) throw new Error(`materials.json ${r.status}`);
    return r.json() as Promise<Record<string, TextureSetInfo>>;
  });
  return manifest;
}

/**
 * Loads (once) the KTX2 maps for a texture set. Repeat is set so that UVs in metres map to the
 * real tile size. Resolves to null for unknown ids or when loading fails (plain colour fallback).
 */
export function loadTextureSet(id: string): Promise<TextureSet | null> {
  let p = sets.get(id);
  if (!p) {
    p = (async () => {
      const [ktx, all] = await Promise.all([loaderReady, getManifest()]);
      const info = all[id];
      if (!info) return null;
      const [diff, nor, rough] = await Promise.all(
        [info.maps.diff, info.maps.nor, info.maps.rough].map((url) => ktx.loadAsync(url)),
      );
      for (const t of [diff!, nor!, rough!]) {
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.set(1 / info.size.w, 1 / info.size.h);
        t.rotation = ((info.rotation ?? 0) * Math.PI) / 180;
        t.anisotropy = Math.min(ANISOTROPY, maxAnisotropy);
        t.needsUpdate = true;
      }
      return { diff: diff!, nor: nor!, rough: rough! };
    })().catch((err: unknown) => {
      console.warn(`Doku yüklenemedi (${id}):`, err);
      return null;
    });
    sets.set(id, p);
  }
  return p;
}
