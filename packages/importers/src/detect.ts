/** File formats the importer accepts (doc §4). */
export type FileFormat = "image" | "pdf" | "dxf" | "dwg" | "ifc" | "svg" | "glb" | "gltf" | "obj";

const EXT: Record<string, FileFormat> = {
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  heic: "image",
  heif: "image",
  pdf: "pdf",
  dxf: "dxf",
  dwg: "dwg",
  ifc: "ifc",
  svg: "svg",
  glb: "glb",
  gltf: "gltf",
  obj: "obj",
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXT).map((e) => `.${e}`);

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) =>
  sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, n = 512) => {
  let s = "";
  for (let i = 0; i < Math.min(n, b.length); i++) s += String.fromCharCode(b[i]!);
  return s;
};

/**
 * File type from its first bytes (magic numbers), falling back to the extension for text
 * formats without a signature (OBJ). Returns null when the content does not match any
 * supported format, e.g. a renamed file.
 */
export function detectFormat(head: Uint8Array, fileName: string): FileFormat | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) return "image"; // PNG
  if (startsWith(head, [0xff, 0xd8, 0xff])) return "image"; // JPEG
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && ascii(head.subarray(8, 12)) === "WEBP")
    return "image";
  if (ascii(head.subarray(4, 8)) === "ftyp" && /hei|mif|msf/.test(ascii(head.subarray(8, 12))))
    return "image"; // HEIC/HEIF
  if (ascii(head, 5) === "%PDF-") return "pdf";
  if (ascii(head, 4) === "glTF") return "glb";
  if (/^AC10\d\d/.test(ascii(head, 6))) return "dwg";
  const text = ascii(head.subarray(head[0] === 0xef ? 3 : 0), 1024);
  if (/^\s*ISO-10303-21;/.test(text)) return "ifc";
  if (/^\s*0\s*\r?\n\s*(SECTION|\$?ACADVER)/.test(text) || /^\s*999\s*\r?\n/.test(text))
    return "dxf";
  if (/<svg[\s>]/i.test(text) && /^\s*(<\?xml|<!--|<!DOCTYPE|<svg)/i.test(text)) return "svg";
  if (/^\s*\{/.test(text) && /"asset"\s*:/.test(text)) return "gltf";
  if (ext === "obj" && /^(\s*(#.*|v|vn|vt|f|o|g|mtllib|usemtl|s)\b[^\n]*\n)+/m.test(text))
    return "obj";
  return null;
}
