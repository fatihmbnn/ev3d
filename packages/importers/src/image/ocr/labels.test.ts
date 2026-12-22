import { describe, expect, it } from "vitest";
import {
  openingTags,
  parseArea,
  parseFinish,
  parseOpeningTag,
  roomBlocks,
  scaleFromAreas,
} from "./labels";
import { roomFromText, type OcrText } from "./parse";

const word = (text: string, x0: number, y0: number, w = 40, h = 10): OcrText => ({
  text,
  x0,
  y0,
  x1: x0 + w,
  y1: y0 + h,
  confidence: 90,
});

describe("plan label parsing", () => {
  it("reads room names and abbreviations as the plan writes them", () => {
    expect(roomFromText("O.ODASI")).toEqual({ name: "Oturma Odası", type: "living" });
    expect(roomFromText("EBVY. YATAK OD.")).toEqual({
      name: "Ebeveyn Yatak Odası",
      type: "bedroom",
    });
    expect(roomFromText("YATAK OD.")).toEqual({ name: "Yatak Odası", type: "bedroom" });
    expect(roomFromText("Ebvy Banyo")).toEqual({ name: "Ebeveyn Banyosu", type: "bathroom" });
    // "v" read as "w" in tiny print.
    expect(roomFromText("Ebw. Banyo")).toEqual({ name: "Ebeveyn Banyosu", type: "bathroom" });
    expect(roomFromText("G.HOLÜ")).toEqual({ name: "Gece Holü", type: "hall" });
    expect(roomFromText("Lv.")).toEqual({ name: "Lavabo", type: "wc" });
    expect(roomFromText("W.c.")).toEqual({ name: "WC", type: "wc" });
    expect(roomFromText("SOYUNMA ALANI")).toEqual({ name: "Soyunma Alanı", type: "other" });
  });

  it("parses areas, opening tags and finishes", () => {
    expect(parseArea("29.09 m2")).toBe(29.09);
    expect(parseArea("10,54m2")).toBe(10.54);
    expect(parseArea("7,00 m²")).toBe(7);
    expect(parseArea("12m")).toBeNull();
    expect(parseArea("90/210")).toBeNull();
    expect(parseOpeningTag("90/210")).toEqual({ width: 0.9, height: 2.1 });
    expect(parseOpeningTag("160 / 150")).toEqual({ width: 1.6, height: 1.5 });
    expect(parseOpeningTag("1.00/2.00")).toEqual({ width: 1, height: 2 });
    expect(parseOpeningTag("10/20")).toBeNull();
    expect(parseFinish("Döş: Ahşap K.")).toEqual({ floor: "parquet_oak" });
    expect(parseFinish("Döş:Ser.Kpl.")).toEqual({ floor: "tile_white" });
    expect(parseFinish("Duvar: Fayans")).toEqual({ wall: "tile_white" });
    expect(parseFinish("Duvar:Saten Alçı")).toEqual({ wall: "paint_white" });
    expect(parseFinish("Tavan: Badana")).toEqual({});
    expect(parseFinish("SALON")).toBeNull();
  });

  it("groups a label block: name, area and finishes under it", () => {
    const texts = [
      word("SALON", 100, 100, 50, 12),
      word("29.09 m2", 108, 114, 36, 8),
      word("Döş: Ahşap K.", 96, 124, 50, 8),
      word("Duvar: Saten Alçı", 92, 133, 60, 8),
      word("Tavan: Badana", 98, 142, 50, 8),
      // Another room far below.
      word("MUTFAK", 100, 400, 60, 12),
      word("16.50 m2", 110, 414, 36, 8),
      word("Döş: Ser. Kpl.", 104, 424, 50, 8),
      word("Duvar: Fayans", 104, 433, 50, 8),
    ];
    expect(roomBlocks(texts)).toEqual([
      expect.objectContaining({
        name: "Salon",
        area: 29.09,
        floorMaterial: "parquet_oak",
        wallMaterial: "paint_white",
      }),
      expect.objectContaining({
        name: "Mutfak",
        area: 16.5,
        floorMaterial: "tile_white",
        wallMaterial: "tile_white",
      }),
    ]);
  });

  it("keeps vision-model lines whole and joins two-line names", () => {
    const line = (text: string, x: number, y: number, w = 40, h = 10) => ({
      ...word(text, x, y, w, h),
      line: true,
    });
    const texts = [
      // Overlapping duplicate read of the same name must not glue into "O.ODASI ODASI".
      line("O.ODASI", 100, 100, 50),
      line("ODASI", 120, 101, 35),
      line("18.00 m2", 108, 113, 36, 8),
      line("SOYUNMA", 300, 100, 50),
      line("ALANI", 308, 111, 32),
      line("Ebvy", 500, 100, 26),
      line("Banyo", 498, 111, 30),
      line("Döş: Ser. Kpl.", 494, 122, 50, 8),
    ];
    expect(roomBlocks(texts)).toEqual([
      expect.objectContaining({ name: "Oturma Odası", area: 18 }),
      expect.objectContaining({ name: "Soyunma Alanı" }),
      expect.objectContaining({ name: "Ebeveyn Banyosu", floorMaterial: "tile_white" }),
    ]);
  });

  it("finds opening tags", () => {
    const tags = openingTags([word("90/210", 10, 10, 20, 5), word("SALON", 100, 100)]);
    expect(tags).toEqual([{ width: 0.9, height: 2.1, x: 20, y: 12.5 }]);
  });

  it("takes the scale from room areas that agree", () => {
    const ppm = 30;
    const rooms = [
      { area: 29.09, areaPx: 29.09 * ppm * ppm },
      { area: 18, areaPx: 18 * ppm * ppm * 1.02 },
      { area: 22.12, areaPx: 22.12 * ppm * ppm * 0.98 },
      // A room whose polygon swallowed a neighbour.
      { area: 4.14, areaPx: 9 * ppm * ppm },
    ];
    const s = scaleFromAreas(rooms)!;
    expect(s.matches).toBe(3);
    expect(s.pixelsPerMeter).toBeCloseTo(ppm, 0);
  });
});
