import {
  analyzeDrawing,
  dxfToDrawing,
  ifcElementsToPlan,
  isRasterPage,
  pdfOpsToDrawing,
  readDxf,
  readIfcElements,
  readSvg,
  resolveRoles,
  streamIfcMeshes,
  type DxfFile,
  type IfcApiLike,
  type LayerRole,
  type PdfOps,
  type PdfTextItem,
  type RGBAImage,
  type WebIfcModule,
} from "@ev3d/importers";
import type { Plan, PlanSource } from "@ev3d/plan-core";
import { importImage, type OnProgress } from "./importImage";
import { locale } from "../../i18n";

/** What an import produced, ready for the result screen. */
export interface FormatResult {
  plan: Plan;
  warnings: string[];
  /** Report lines for the result screen. */
  lines: string[];
  /** Model plans (GLB, IFC geometry) go to 3D; everything else to the 2D correction screen. */
  target: "editor" | "viewer";
}

const UNIT_NAME: Record<number, string> = { 1000: "mm", 100: "cm", 1: "m", 10: "dm" };

function vectorResult(d: ReturnType<typeof analyzeDrawing>, extra: string[] = []): FormatResult {
  const scale =
    d.report.scale.source === "units"
      ? `Ölçek dosyadaki birimden (${UNIT_NAME[d.report.scale.unitsPerMetre] ?? `${d.report.scale.unitsPerMetre}/m`})`
      : d.report.scale.source === "doors"
        ? "Ölçek kapı yaylarından tahmin edildi"
        : "Ölçek duvar kalınlığından tahmin edildi";
  return {
    plan: d.plan,
    warnings: d.warnings,
    lines: [
      `${d.report.walls} duvar, ${d.report.openings} kapı/pencere, ${d.plan.floors[0]!.rooms.length} oda bulundu.`,
      scale + ".",
      ...(Math.abs(d.report.deskewDeg) > 0.2
        ? [`Çizim ${d.report.deskewDeg.toFixed(1)}° döndürülerek hizalandı.`]
        : []),
      ...extra,
    ],
    target: "editor",
  };
}

// ---- DXF / DWG -----------------------------------------------------------------------------

export const readDxfText = (text: string): DxfFile => readDxf(text);

export function importDxf(
  file: DxfFile,
  fileName: string,
  roles: Record<string, LayerRole>,
  unitsPerMetre: number,
  format: PlanSource["format"] = "dxf",
): FormatResult {
  const drawing = dxfToDrawing(file, roles);
  const res = analyzeDrawing(drawing, { fileName, format, unitsPerMetre });
  const used = Object.entries(roles)
    .filter(([, r]) => r !== "ignore")
    .map(([n, r]) => `${n} → ${ROLE_TR[r]}`);
  return vectorResult(res, used.length ? [`Katmanlar: ${used.join(", ")}.`] : []);
}

export const ROLE_TR: Record<LayerRole, string> = {
  wall: "Duvar",
  door: "Kapı",
  window: "Pencere",
  text: "Yazı",
  ignore: "Yoksay",
};

/** DWG → DXF text through the local server (doc §4.4). */
export async function convertDwg(file: File): Promise<string> {
  let res: Response;
  try {
    res = await fetch("/api/convert-dwg", {
      method: "POST",
      body: file,
      headers: { "content-type": "application/octet-stream" },
    });
  } catch {
    throw new Error(
      "DWG sunucusuna ulaşılamadı. DWG'yi DXF veya PDF olarak dışa aktarıp yükleyin.",
    );
  }
  if (!res.ok) {
    let msg = `DWG dönüştürülemedi (${res.status}).`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      // non-JSON error page (e.g. no server behind the proxy)
      msg = "DWG sunucusu çalışmıyor. DWG'yi DXF veya PDF olarak dışa aktarıp yükleyin.";
    }
    throw new Error(msg);
  }
  return res.text();
}

// ---- SVG -----------------------------------------------------------------------------------

export async function importSvg(file: File): Promise<FormatResult> {
  const res = analyzeDrawing(readSvg(await file.text()), { fileName: file.name, format: "svg" });
  return vectorResult(res);
}

// ---- PDF -----------------------------------------------------------------------------------

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;
async function pdfjs(): Promise<PdfJs> {
  pdfjsPromise ??= (async () => {
    const [lib, worker] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  })();
  return pdfjsPromise;
}

export type PdfDoc = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;

export async function openPdf(file: File): Promise<PdfDoc> {
  const lib = await pdfjs();
  return lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

/** Small page previews for the page picker. */
export async function pdfThumbnail(doc: PdfDoc, pageNo: number, width = 220): Promise<string> {
  const page = await doc.getPage(pageNo);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp0.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  await page.render({ canvas, viewport: vp }).promise;
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** Renders a page so its longer side is `side` px (doc §4.2: scanned pages at 2000 px). */
async function renderPage(doc: PdfDoc, pageNo: number, side = 2000): Promise<RGBAImage> {
  const page = await doc.getPage(pageNo);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: side / Math.max(vp0.width, vp0.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport: vp }).promise;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data };
}

/** One page of a PDF: vector linework → DXF-like analysis, a scanned page → image pipeline. */
export async function importPdfPage(
  doc: PdfDoc,
  pageNo: number,
  fileName: string,
  onProgress: OnProgress,
): Promise<FormatResult> {
  const lib = await pdfjs();
  onProgress("Sayfa okunuyor", 0.05);
  const page = await doc.getPage(pageNo);
  const [ops, text] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
  const read = pdfOpsToDrawing(ops, lib.OPS as unknown as PdfOps, text.items as PdfTextItem[]);
  const pageNote =
    doc.numPages > 1 ? [`${doc.numPages} sayfadan ${pageNo}. sayfa kullanıldı.`] : [];
  if (!isRasterPage(read)) {
    try {
      onProgress("Vektör çizgiler analiz ediliyor", 0.5);
      return vectorResult(analyzeDrawing(read.drawing, { fileName, format: "pdf" }), [
        "Sayfa vektör çizim olarak okundu.",
        ...pageNote,
      ]);
    } catch {
      // Not a usable vector plan (e.g. only a frame around an image): fall back to pixels.
    }
  }
  onProgress("Sayfa görüntüye çevriliyor", 0.1);
  const image = await renderPage(doc, pageNo);
  const r = await importImage(image, fileName, (s, f) => onProgress(s, 0.1 + f * 0.9), {
    format: "pdf",
  });
  return {
    plan: r.plan,
    warnings: r.warnings,
    lines: [
      `${r.report.walls} duvar, ${r.plan.floors[0]!.openings.length} kapı/pencere, ${r.plan.floors[0]!.rooms.length} oda bulundu.`,
      "Taranmış sayfa: görüntü analiziyle okundu.",
      ...pageNote,
    ],
    target: "editor",
  };
}

// ---- IFC -----------------------------------------------------------------------------------

type WebIfc = WebIfcModule & {
  IfcAPI: new () => IfcApiLike & {
    Init(
      handler?: (path: string, prefix: string) => string,
      forceSingleThread?: boolean,
    ): Promise<void>;
  };
};

async function openIfc(file: File) {
  const [W, wasm] = await Promise.all([
    import("web-ifc") as unknown as Promise<WebIfc>,
    import("web-ifc/web-ifc.wasm?url"),
  ]);
  const api = new W.IfcAPI();
  // Single thread: the page is not cross-origin isolated (no SharedArrayBuffer).
  await api.Init(() => wasm.default, true);
  const m = api.OpenModel(new Uint8Array(await file.arrayBuffer()));
  return { W, api, m };
}

/** IFC mode "b" (default): building elements → editable PlanJSON. */
export async function importIfcPlan(file: File, onProgress: OnProgress): Promise<FormatResult> {
  onProgress("IFC okunuyor", 0.1);
  const { W, api, m } = await openIfc(file);
  try {
    onProgress("Duvarlar ve boşluklar çıkarılıyor", 0.4);
    const read = readIfcElements(api, W, m);
    const res = ifcElementsToPlan(read.elements, read.storeys, { fileName: file.name });
    const floors = res.plan.floors;
    return {
      plan: res.plan,
      warnings: res.warnings,
      lines: [
        `${res.report.walls} duvar, ${res.report.openings} kapı/pencere, ${floors.reduce((n, f) => n + f.rooms.length, 0)} oda bulundu (${read.schema}).`,
        `${res.report.spaces} IfcSpace adı odalara verildi.`,
        ...(floors.length > 1
          ? [`${floors.length} kat bulundu; editör şimdilik ilk katı düzenler.`]
          : []),
      ],
      target: "editor",
    };
  } finally {
    api.CloseModel(m);
  }
}

/** IFC mode "a": the model's own geometry, shown as it is (converted to GLB). */
export async function importIfcModel(file: File, onProgress: OnProgress): Promise<FormatResult> {
  onProgress("IFC okunuyor", 0.1);
  const { W, api, m } = await openIfc(file);
  const three = await import("three");
  // Spaces and openings are invisible volumes: drawn, they would hide the rooms and fool the
  // floor detection with their top faces.
  const hidden = new Set<number>();
  for (const type of [W.IFCSPACE, W.IFCOPENINGELEMENT]) {
    const v = api.GetLineIDsWithType(m, type);
    for (let i = 0; i < v.size(); i++) hidden.add(v.get(i));
  }
  const scene = new three.Group();
  const materials = new Map<string, InstanceType<typeof three.MeshStandardMaterial>>();
  try {
    onProgress("Geometri hazırlanıyor", 0.4);
    streamIfcMeshes(api, m, (part) => {
      if (hidden.has(part.expressID)) return;
      const g = new three.BufferGeometry();
      g.setAttribute("position", new three.BufferAttribute(part.positions, 3));
      g.setAttribute("normal", new three.BufferAttribute(part.normals, 3));
      g.setIndex(new three.BufferAttribute(part.indices, 1));
      const [r, gr, b, a] = part.color;
      const key = [r, gr, b, a].map((v) => v.toFixed(3)).join(",");
      let mat = materials.get(key);
      if (!mat) {
        mat = new three.MeshStandardMaterial({
          color: new three.Color(r, gr, b),
          roughness: 0.8,
          transparent: a < 0.99,
          opacity: a,
          side: three.DoubleSide,
        });
        materials.set(key, mat);
      }
      scene.add(new three.Mesh(g, mat));
    });
  } finally {
    api.CloseModel(m);
  }
  onProgress("Model kaydediliyor", 0.8);
  const { modelPlan, sceneToGlb } = await import("@/features/model/importModel");
  const r = await modelPlan(scene, await sceneToGlb(scene), file.name, "ifc");
  return {
    plan: r.plan,
    warnings: r.warnings,
    lines: [
      `IFC geometrisi olduğu gibi gösterilecek (${scene.children.length} parça).`,
      `Boyut ${r.report.size.x.toFixed(1)} × ${r.report.size.z.toFixed(1)} m, yükseklik ${r.report.size.y.toFixed(1)} m.`,
      "Bu modda duvar düzenlenemez; eşya ekleme ve gezinme çalışır.",
    ],
    target: "viewer",
  };
}

// ---- GLB / OBJ -----------------------------------------------------------------------------

export async function importModel(file: File, onProgress: OnProgress): Promise<FormatResult> {
  onProgress("Model okunuyor", 0.2);
  const { importModelFile } = await import("@/features/model/importModel");
  const r = await importModelFile(file);
  return {
    plan: r.plan,
    warnings: r.warnings,
    lines: [
      `Model ${r.report.unit} biriminde okundu; ${r.report.triangles.toLocaleString(locale())} üçgen.`,
      `Boyut ${r.report.size.x.toFixed(1)} × ${r.report.size.z.toFixed(1)} m, yükseklik ${r.report.size.y.toFixed(1)} m.`,
      "Zemin en büyük yatay yüzeyden bulundu. Duvar düzenlenemez; eşya ekleme ve gezinme çalışır.",
    ],
    target: "viewer",
  };
}

export { resolveRoles };
