import { floorBounds, type Plan } from "@ev3d/plan-core";

const esc = (n: number) => (Math.round(n * 1000) / 1000).toString();

/**
 * Plan drawing for the "Projelerim" list when no 3D image exists yet: rooms as soft fills,
 * walls at their thickness, north up as in the editor. Returns an SVG data URL.
 */
export function planThumbnail(plan: Plan, width = 320, height = 200): string {
  const floor = plan.floors[0]!;
  const { min, max } = floorBounds(floor);
  const pad = 0.6;
  const w = Math.max(max.x - min.x, 1) + pad * 2;
  const h = Math.max(max.y - min.y, 1) + pad * 2;
  const vb = `${esc(min.x - pad)} ${esc(min.y - pad)} ${esc(w)} ${esc(h)}`;
  const rooms = floor.rooms
    .map((r) => `<polygon points="${r.polygon.map((p) => `${esc(p.x)},${esc(p.y)}`).join(" ")}"/>`)
    .join("");
  const walls = floor.walls
    .map(
      (wl) =>
        `<line x1="${esc(wl.a.x)}" y1="${esc(wl.a.y)}" x2="${esc(wl.b.x)}" y2="${esc(wl.b.y)}" stroke-width="${esc(wl.thickness)}"/>`,
    )
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">` +
    `<rect x="${esc(min.x - pad)}" y="${esc(min.y - pad)}" width="${esc(w)}" height="${esc(h)}" fill="#f4f2ee"/>` +
    `<g fill="#e6dccb">${rooms}</g>` +
    `<g stroke="#3d3a36" stroke-linecap="square">${walls}</g>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
