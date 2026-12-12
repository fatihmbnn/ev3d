import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scorePlan, type ExpectedPlan } from "../score";
import { analyzeDrawing } from "./analyze";
import type { LayerRole } from "./drawing";
import { dxfToDrawing, readDxf, resolveRoles } from "./dxf";
import { readSvg } from "./svg";
import { readIfcElements, type IfcApiLike, type WebIfcModule } from "../ifc/read";
import { ifcElementsToPlan } from "../ifc/toPlan";
import { isRasterPage, pdfOpsToDrawing, type PdfOps, type PdfTextItem } from "./pdf";

const root = join(__dirname, "..", "..", "..", "..", "tests", "fixtures", "formats");
const expected = (format: string, file: string) =>
  JSON.parse(
    readFileSync(join(root, format, file.replace(/\.[^.]+$/, ".expected.json")), "utf8"),
  ) as {
    plan: ExpectedPlan;
    units?: string;
    unitsGuessed?: boolean;
    unknownLayers?: string[];
    mapLayers?: Record<string, LayerRole>;
  };

/** Every format fixture must give a usable plan: walls, openings and room names. */
function expectGood(plan: ReturnType<typeof analyzeDrawing>["plan"], exp: ExpectedPlan) {
  const floor = plan.floors[0]!;
  const r = scorePlan(exp, floor);
  expect(r.walls.correct / r.walls.expected).toBeGreaterThanOrEqual(0.9);
  expect(r.walls.extra).toBeLessThanOrEqual(1);
  expect(r.openings.found / r.openings.expected).toBeGreaterThanOrEqual(0.9);
  expect(r.openings.typeCorrect / r.openings.expected).toBeGreaterThanOrEqual(0.85);
  expect(floor.rooms.length).toBe(exp.rooms.length);
  expect(r.openings.extra).toBeLessThanOrEqual(1);
  const names = floor.rooms.map((x) => x.name);
  for (const room of exp.rooms) expect(names).toContain(room.name);
  return r;
}

describe("DXF", () => {
  for (const file of ["01-katmanli-2-1.dxf", "02-katman-eslestir-l.dxf"]) {
    it(file, () => {
      const exp = expected("dxf", file);
      const dxf = readDxf(readFileSync(join(root, "dxf", file), "utf8"));
      expect(dxf.units.guessed).toBe(exp.unitsGuessed);
      expect(dxf.units.unitsPerMetre).toBe(exp.units === "mm" ? 1000 : 100);
      const unknown = dxf.layers.filter((l) => l.role === null).map((l) => l.name);
      for (const l of exp.unknownLayers ?? []) expect(unknown).toContain(l);
      const roles = resolveRoles(dxf.layers, exp.mapLayers);
      const res = analyzeDrawing(dxfToDrawing(dxf, roles), { fileName: file, format: "dxf" });
      expect(res.plan.source.format).toBe("dxf");
      expect(res.report.scale.source).toBe("units");
      expectGood(res.plan, exp.plan);
    });
  }

  it("finds no walls until the unknown wall layer is mapped", () => {
    const dxf = readDxf(readFileSync(join(root, "dxf", "02-katman-eslestir-l.dxf"), "utf8"));
    expect(() =>
      analyzeDrawing(dxfToDrawing(dxf, resolveRoles(dxf.layers)), { fileName: "x", format: "dxf" }),
    ).toThrow(/duvar/i);
  });
});

describe("SVG", () => {
  for (const file of ["01-cizgi-2-1.svg", "02-dolgu-l.svg"]) {
    it(file, () => {
      const exp = expected("svg", file);
      const drawing = readSvg(readFileSync(join(root, "svg", file), "utf8"));
      const res = analyzeDrawing(drawing, { fileName: file, format: "svg" });
      expect(res.report.scale.source).toBe("doors");
      expectGood(res.plan, exp.plan);
    });
  }
});

describe("PDF", () => {
  async function openPage(file: string, pageNo = 1) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const data = new Uint8Array(readFileSync(join(root, "pdf", file)));
    const doc = await pdfjs.getDocument({ data }).promise;
    const page = await doc.getPage(pageNo);
    const ops = await page.getOperatorList();
    const text = await page.getTextContent();
    return {
      pages: doc.numPages,
      result: pdfOpsToDrawing(ops, pdfjs.OPS as unknown as PdfOps, text.items as PdfTextItem[]),
    };
  }

  it("01-vektor-2-1.pdf reads the vector linework", async () => {
    const exp = expected("pdf", "01-vektor-2-1.pdf");
    const { pages, result } = await openPage("01-vektor-2-1.pdf");
    expect(pages).toBe(1);
    expect(isRasterPage(result)).toBe(false);
    const res = analyzeDrawing(result.drawing, { fileName: "01-vektor-2-1.pdf", format: "pdf" });
    expect(res.report.scale.source).toBe("doors");
    expectGood(res.plan, exp.plan);
  });

  it("03-iki-sayfa-l.pdf: filled walls on page 2 of a brochure", async () => {
    const exp = expected("pdf", "03-iki-sayfa-l.pdf");
    const cover = await openPage("03-iki-sayfa-l.pdf", 1);
    expect(cover.pages).toBe(2);
    expect(() => analyzeDrawing(cover.result.drawing, { fileName: "x", format: "pdf" })).toThrow();
    const { result } = await openPage("03-iki-sayfa-l.pdf", 2);
    const res = analyzeDrawing(result.drawing, { fileName: "03-iki-sayfa-l.pdf", format: "pdf" });
    expectGood(res.plan, exp.plan);
  });

  it("02-taranmis-l.pdf is detected as a scanned page", async () => {
    const { result } = await openPage("02-taranmis-l.pdf");
    expect(isRasterPage(result)).toBe(true);
  });
});

describe("IFC", () => {
  for (const file of ["01-ifc4-2-1.ifc", "02-ifc2x3-mm-l.ifc"]) {
    it(
      file,
      async () => {
        const W = (await import("web-ifc")) as unknown as WebIfcModule & {
          IfcAPI: new () => IfcApiLike & { Init(h?: unknown, single?: boolean): Promise<void> };
        };
        const api = new W.IfcAPI();
        await api.Init(undefined, true);
        const m = api.OpenModel(new Uint8Array(readFileSync(join(root, "ifc", file))));
        const read = readIfcElements(api, W, m);
        api.CloseModel(m);
        const res = ifcElementsToPlan(read.elements, read.storeys, { fileName: file });
        expect(res.plan.source.format).toBe("ifc");
        expect(res.report.skipped).toBe(0);
        const r = expectGood(res.plan, expected("ifc", file).plan);
        expect(r.scaleErrorPct).toBeLessThan(1);
      },
      60_000,
    );
  }
});
