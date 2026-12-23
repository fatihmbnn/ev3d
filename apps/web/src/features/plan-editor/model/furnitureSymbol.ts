import type { FurnitureSpec } from "@ev3d/plan-core";

/**
 * Floor plan symbols of furniture, in metres around the item's centre: x along the width, y
 * towards the front (the back is at −d/2).
 */
export type Stroke =
  | { kind: "rect"; x: number; y: number; w: number; h: number; r?: number }
  | { kind: "ellipse"; x: number; y: number; rx: number; ry: number }
  | { kind: "line"; points: number[] };

export interface FurnitureSymbol {
  /** Body, filled. */
  body: Stroke;
  /** Lines on top. */
  detail: Stroke[];
  /** Hangs above the floor: drawn dashed and without a fill. */
  above: boolean;
}

const ROUND = /^(round_table|coffee_table_round|bistro_table|vase|plant_|lamp_table|ceiling_lamp)/;
const rect = (x: number, y: number, w: number, h: number, r = 0): Stroke => ({
  kind: "rect",
  x,
  y,
  w,
  h,
  r,
});
const line = (...points: number[]): Stroke => ({ kind: "line", points });
const ellipse = (x: number, y: number, rx: number, ry = rx): Stroke => ({
  kind: "ellipse",
  x,
  y,
  rx,
  ry,
});

export function furnitureSymbol(
  spec: FurnitureSpec & { id: string; category: string },
): FurnitureSymbol {
  const { w, d, h } = spec.dimensions;
  const x = -w / 2;
  const y = -d / 2;
  const above = spec.placement === "wall" || spec.placement === "ceiling";
  const of = (body: Stroke, ...detail: Stroke[]): FurnitureSymbol => ({ body, detail, above });
  const box = (r = 0) => rect(x, y, w, d, r);
  const { id } = spec;

  if (ROUND.test(id)) {
    const body = ellipse(0, 0, w / 2, d / 2);
    if (id.startsWith("plant_") || id === "ceiling_lamp")
      return of(body, line(-w / 2, 0, w / 2, 0), line(0, -d / 2, 0, d / 2));
    return of(body);
  }
  if (id.startsWith("bed_")) {
    const pillows = w > 1.3 ? 2 : 1;
    const pw = (w - 0.1 * (pillows + 1)) / pillows;
    return of(
      box(0.05),
      ...Array.from({ length: pillows }, (_, i) =>
        rect(x + 0.1 + i * (pw + 0.1), y + 0.14, pw, 0.36, 0.08),
      ),
      line(x, y + 0.66, x + w, y + 0.66),
    );
  }
  if (id === "ottoman_01") return of(box(0.08));
  if (spec.category === "oturma") {
    const back = Math.min(0.24, d * 0.28);
    const arm = Math.min(0.2, w * 0.16);
    const seats = w > 2.4 ? 3 : w > 1.4 ? 2 : 1;
    const sw = (w - 2 * arm) / seats;
    return of(
      box(0.1),
      rect(x + arm, y + back, w - 2 * arm, d - back, 0.04),
      ...Array.from({ length: seats - 1 }, (_, i) =>
        line(x + arm + (i + 1) * sw, y + back, x + arm + (i + 1) * sw, y + d),
      ),
    );
  }
  if (/chair/.test(id)) return of(box(0.08), line(x + 0.04, y + 0.07, x + w - 0.04, y + 0.07));
  if (id === "toilet") {
    const tank = d * 0.28;
    const bowl = (d - tank) / 2;
    return of(
      box(0.05),
      line(x, y + tank, x + w, y + tank),
      ellipse(0, y + tank + bowl, w * 0.4, bowl * 0.88),
    );
  }
  if (id === "bathroom_sink") return of(box(0.04), ellipse(0, 0.02, w * 0.34, d * 0.3));
  if (id === "bathtub") return of(box(0.04), rect(x + 0.07, y + 0.07, w - 0.14, d - 0.14, 0.25));
  if (id === "shower") return of(box(), line(x, y, x + w, y + d), line(x + w, y, x, y + d));
  if (id === "washer") return of(box(0.02), ellipse(0, 0.03, Math.min(w, d) * 0.34));
  if (id === "kitchen_sink") return of(box(), rect(x + 0.12, y + 0.12, w - 0.24, d - 0.24, 0.05));
  if (id === "stove" || id === "kitchen_hob")
    return of(
      box(),
      ...[-1, 1].flatMap((a) =>
        [-1, 1].map((b) => ellipse(a * w * 0.22, b * d * 0.2, Math.min(w, d) * 0.13)),
      ),
    );
  if (id === "rug") return of(box(), rect(x + 0.08, y + 0.08, w - 0.16, d - 0.16));
  if (above) return of(box());
  // Tall storage: crossed out, as is usual for what reaches above the cut of a plan.
  if ((spec.category === "depolama" || spec.category === "mutfak") && h > 1.4)
    return of(box(), line(x, y, x + w, y + d));
  if (spec.category === "depolama" || spec.category === "mutfak")
    return of(box(), line(x, y + d - 0.04, x + w, y + d - 0.04));
  return of(box(0.02));
}
