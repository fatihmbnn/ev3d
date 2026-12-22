import type { Plan } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { applyOpeningTags, buildPlan, labelForRoom, nameShafts, plausibleLabel } from "./toPlan";

type Floor = Plan["floors"][number];

const floor = (): Floor => ({
  id: "f0",
  name: "Zemin",
  elevation: 0,
  walls: [
    {
      id: "w0",
      a: { x: 0, y: 0 },
      b: { x: 6, y: 0 },
      kind: "exterior",
      thickness: 0.25,
      height: 2.7,
      confidence: 1,
    },
  ],
  openings: [
    {
      id: "o0",
      wallId: "w0",
      type: "passage",
      offset: 1.5,
      width: 1.1,
      height: 2.1,
      sill: 0,
      swing: "none",
      swingSide: "front",
      confidence: 0.5,
    },
    {
      id: "o1",
      wallId: "w0",
      type: "door",
      offset: 4.5,
      width: 0.85,
      height: 2.1,
      sill: 0,
      swing: "left",
      swingSide: "front",
      confidence: 0.5,
    },
  ],
  rooms: [],
  furniture: [],
});

describe("plan labels", () => {
  it("sets opening sizes and kinds from the nearest size tag", () => {
    const ppm = 50;
    const tags = [
      // 160/150 beside the first gap: a window, sill so that the top is at 2.4 m.
      { width: 1.6, height: 1.5, x: 1.5 * ppm, y: -0.3 * ppm },
      // 90/210 beside the door.
      { width: 0.9, height: 2.1, x: 4.4 * ppm, y: 0.3 * ppm },
      // A tag far from any opening is ignored.
      { width: 0.9, height: 2.1, x: 3 * ppm, y: 5 * ppm },
    ];
    const [a, b] = applyOpeningTags(floor(), tags, ppm);
    expect(a).toMatchObject({ type: "window", width: 1.6, height: 1.5, sill: 0.9 });
    expect(b).toMatchObject({ type: "door", width: 0.9, height: 2.1, sill: 0 });
    expect(b!.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("trusts the drawing over a tag that contradicts it", () => {
    const f = floor();
    f.openings = [{ ...f.openings[0]!, type: "door", offset: 1.5, width: 1, confidence: 0.98 }];
    // "100/220" misread as "160/150", and a window tag of the right width on a drawn leaf.
    for (const width of [1.6, 1]) {
      const out = applyOpeningTags(f, [{ width, height: 1.5, x: 75, y: -10 }], 50);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ type: "door", width: 1 });
    }
  });

  it("prefers the fuller of two readings of one name", () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 0, y: 1 },
    ];
    const labels = [
      { name: "Banyo", type: "bathroom" as const, x: 50, y: 30, area: 1.6 },
      { name: "Ebeveyn Banyosu", type: "bathroom" as const, x: 50, y: 20 },
    ];
    expect(labelForRoom(poly, labels, 50)).toMatchObject({ name: "Ebeveyn Banyosu", area: 1.6 });
  });

  it("adds the opening a tag stands beside when none was found there", () => {
    const ppm = 50;
    const f = floor();
    f.openings = [];
    // 100/210 drawn just below the wall at x = 3 m; 160/150 far from any wall is ignored.
    const tags = [
      { width: 1, height: 2.1, x: 3 * ppm, y: 0.35 * ppm },
      { width: 1.6, height: 1.5, x: 3 * ppm, y: 4 * ppm },
    ];
    const out = applyOpeningTags(f, tags, ppm);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ wallId: "w0", type: "door", offset: 3, width: 1, height: 2.1 });
  });

  it("names a room after the label with an area when it holds several", () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const labels = [
      { name: "Soyunma Alanı", type: "other" as const, x: 100, y: 50 },
      { name: "Ebeveyn Yatak Odası", type: "bedroom" as const, x: 100, y: 150, area: 15.2 },
      { name: "Salon", type: "living" as const, x: 500, y: 50, area: 30 },
    ];
    expect(labelForRoom(poly, labels, 50)?.name).toBe("Ebeveyn Yatak Odası");
  });

  it("names closed cupboard-sized spaces as shafts", () => {
    const w = (id: string, ax: number, ay: number, bx: number, by: number) => ({
      ...floor().walls[0]!,
      id,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
    });
    const walls = [w("a", 0, 0, 0.8, 0), w("b", 0.8, 0, 0.8, 0.9)];
    const room = {
      id: "r0",
      name: "Oda 3",
      type: "other" as const,
      polygon: [
        { x: 0, y: 0 },
        { x: 0.8, y: 0 },
        { x: 0.8, y: 0.9 },
        { x: 0, y: 0.9 },
      ],
      floorMaterial: "parquet_oak",
      ceilingMaterial: "paint_white",
      wallMaterial: "paint_white",
    };
    expect(nameShafts([room], walls, [])[0]!.name).toBe("Şaft");
    const door = { ...floor().openings[0]!, wallId: "b", offset: 0.45, width: 0.7 };
    expect(nameShafts([room], walls, [door])[0]!.name).toBe("Oda 3");
    expect(nameShafts([{ ...room, name: "WC" }], walls, [])[0]!.name).toBe("WC");
  });

  it("rejects labels that do not fit the room", () => {
    const l = { name: "Salon", type: "living" as const, x: 0, y: 0 };
    expect(plausibleLabel({ ...l, area: 29 }, 28)).toBe(true);
    expect(plausibleLabel({ ...l, area: 29 }, 1.4)).toBe(false);
    expect(plausibleLabel(l, 1.4)).toBe(false);
    expect(plausibleLabel({ ...l, name: "WC", type: "wc" }, 1.4)).toBe(true);
  });

  it("takes floor and wall finishes from the label block", () => {
    const ppm = 50;
    const box = (x0: number, y0: number, x1: number, y1: number) => [
      { a: { x: x0, y: y0 }, b: { x: x1, y: y0 }, thickness: 10, confidence: 1 },
      { a: { x: x1, y: y0 }, b: { x: x1, y: y1 }, thickness: 10, confidence: 1 },
      { a: { x: x1, y: y1 }, b: { x: x0, y: y1 }, thickness: 10, confidence: 1 },
      { a: { x: x0, y: y1 }, b: { x: x0, y: y0 }, thickness: 10, confidence: 1 },
    ];
    const { plan } = buildPlan({
      walls: box(0, 0, 200, 150),
      openings: [],
      pixelsPerMeter: ppm,
      wallThickness: 10,
      labels: [
        {
          name: "Mutfak",
          type: "kitchen",
          x: 100,
          y: 75,
          area: 11,
          floorMaterial: "tile_white",
          wallMaterial: "tile_white",
        },
      ],
      fileName: "x.png",
    });
    expect(plan.floors[0]!.rooms[0]).toMatchObject({
      name: "Mutfak",
      floorMaterial: "tile_white",
      wallMaterial: "tile_white",
    });
  });
});
