import { roomBlocks } from "./labels";
import { describe, expect, it } from "vitest";
import {
  dimensionLabels,
  groupWords,
  parseDimension,
  roomFromText,
  scaleFromDimensions,
  type OcrText,
} from "./parse";

const word = (text: string, x0: number, y0: number, w = 40, h = 20, confidence = 90): OcrText => ({
  text,
  x0,
  y0,
  x1: x0 + w,
  y1: y0 + h,
  confidence,
});

describe("OCR parsing", () => {
  it("parses dimension labels in common formats", () => {
    expect(parseDimension("4,20")).toBe(4.2);
    expect(parseDimension("4.20 m")).toBe(4.2);
    expect(parseDimension("420")).toBe(4.2);
    expect(parseDimension("350 cm")).toBe(3.5);
    expect(parseDimension("3m")).toBe(3);
    expect(parseDimension("4,5O")).toBe(4.5); // O read for 0
    expect(parseDimension("16,0 m²")).toBeNull();
    expect(parseDimension("16,0 mi")).toBeNull();
    expect(parseDimension("2")).toBeNull();
    expect(parseDimension("Salon")).toBeNull();
  });

  it("recognizes room names and abbreviations", () => {
    expect(roomFromText("SALON")).toEqual({ name: "Salon", type: "living" });
    expect(roomFromText("Y.ODASI 2")).toEqual({ name: "Yatak Odası 2", type: "bedroom" });
    expect(roomFromText("yatak odası")).toEqual({ name: "Yatak Odası", type: "bedroom" });
    expect(roomFromText("ANTRE")).toEqual({ name: "Antre", type: "hall" });
    expect(roomFromText("Wc")).toEqual({ name: "WC", type: "wc" });
    expect(roomFromText("Banyo")).toEqual({ name: "Banyo", type: "bathroom" });
    expect(roomFromText("16,0 m²")).toBeNull();
  });

  it("joins words of one line into phrases", () => {
    const g = groupWords([
      word("Yatak", 100, 50, 50),
      word("Odası", 158, 52, 50),
      word("1", 214, 51, 10),
      word("Salon", 100, 300),
    ]);
    expect(g.map((p) => p.text)).toEqual(["Yatak Odası 1", "Salon"]);
    expect(roomBlocks(g)).toEqual([
      { name: "Yatak Odası 1", type: "bedroom", x: 162, y: 61 },
      { name: "Salon", type: "living", x: 120, y: 310 },
    ]);
  });

  it("estimates the scale from dimension chains between wall lines", () => {
    // Walls at x = 100, 460, 685, 1090 → spans 4,00 / 2,50 / 4,50 m at 90 px/m.
    const dims = dimensionLabels([
      word("4,00", 260, 10),
      word("2,50", 552, 10),
      word("4,50 m", 867, 10, 50),
      // Room area: "16,0" + "mi" (m² as OCR reads it) must not count as a 16 m dimension.
      word("16,0", 250, 300),
      word("mi", 295, 300, 20, 20, 60),
    ]);
    // Horizontal walls at y = 60 and 500: the chain at y = 20 lies outside them.
    const s = scaleFromDimensions(dims, [100, 460, 685, 1090], [60, 500])!;
    expect(s.matches).toBe(3);
    expect(s.pixelsPerMeter).toBeCloseTo(90, 0);
    expect(scaleFromDimensions(dims.slice(0, 1), [100, 460], [60, 500])).toBeNull();
  });

  it("does not take room areas that lost their ² for lengths", () => {
    // Two rooms 4 m wide (360 px at 90 px/m) labelled "16,0 m" and "15,0 m" inside, no chain.
    const areas = dimensionLabels([word("16,0 m", 260, 250, 50), word("15,0 m", 620, 250, 50)]);
    expect(areas).toHaveLength(2);
    const walls = { xs: [100, 460, 820], ys: [60, 500] };
    // Door widths say 90 px/m: the area cluster (~23 px/m) is rejected.
    expect(scaleFromDimensions(areas, walls.xs, walls.ys, { hint: 90 })).toBeNull();
  });

  it("knows the number under a room name is its area", () => {
    const dims = dimensionLabels([
      word("SALON", 260, 230, 60),
      word("16,0 m", 260, 252, 50),
      word("4,00", 260, 10),
    ]);
    expect(dims.map((d) => d.metres)).toEqual([4]);
  });
});
