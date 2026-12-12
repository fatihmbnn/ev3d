// SVG floor plan writer for the fixture set (plan y down = SVG y down).
import { openingSymbols, planBounds, roomLabels, wallRects } from "./drawing.mjs";

const f = (v) => +v.toFixed(2);

/**
 * @param opt.ppm        SVG user units per metre (the importer must infer the scale)
 * @param opt.wallStyle  "stroke" (thick centre-line strokes) | "fill" (filled outline polygons)
 * @param opt.group      transform of the drawing group, e.g. "translate(40 30) scale(2)"
 */
export function planToSvg(plan, opt) {
  const k = opt.ppm;
  const b = planBounds(plan);
  const m = 1.5;
  const P = (p) => ({ x: f((p.x - b.minX + m) * k), y: f((p.y - b.minY + m) * k) });
  const scale = opt.groupScale ?? 1;
  const W = f((b.maxX - b.minX + 2 * m) * k * scale + 80);
  const H = f((b.maxY - b.minY + 2 * m) * k * scale + 60);
  const out = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
  );
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  out.push(`<g id="plan"${opt.group ? ` transform="${opt.group}"` : ""}>`);

  out.push(`<g id="duvarlar">`);
  for (const r of wallRects(plan)) {
    if (opt.wallStyle === "stroke") {
      const a = P(r.a);
      const e = P(r.b);
      out.push(
        `<line x1="${a.x}" y1="${a.y}" x2="${e.x}" y2="${e.y}" stroke="#1f2937" stroke-width="${f(r.thickness * k)}" stroke-linecap="butt"/>`,
      );
    } else {
      const pts = r.corners.map(P).map((p) => `${p.x},${p.y}`);
      out.push(`<polygon points="${pts.join(" ")}" fill="#1f2937" stroke="none"/>`);
    }
  }
  out.push(`</g>`);

  out.push(
    `<g id="kapilar-pencereler" fill="none" stroke="#374151" stroke-width="${f(0.02 * k)}">`,
  );
  for (const s of openingSymbols(plan)) {
    if (s.type === "window") {
      for (const [a, e] of s.lines) {
        const p = P(a);
        const q = P(e);
        out.push(`<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`);
      }
    } else if (s.type === "door") {
      const h = P(s.leaf[0]);
      const l = P(s.leaf[1]);
      const fr = P(s.arc.from);
      const r = f(s.arc.radius * k);
      // Sweep flag: 1 = clockwise on screen (y down), from the leaf end to the free end.
      const cross = (l.x - h.x) * (fr.y - h.y) - (l.y - h.y) * (fr.x - h.x);
      out.push(
        `<path d="M ${h.x} ${h.y} L ${l.x} ${l.y} A ${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${fr.x} ${fr.y}"/>`,
      );
    }
  }
  out.push(`</g>`);

  out.push(
    `<g id="yazilar" font-family="Arial, sans-serif" font-size="${f(0.3 * k)}" fill="#111827" text-anchor="middle">`,
  );
  for (const t of roomLabels(plan)) {
    const p = P(t);
    out.push(`<text x="${p.x}" y="${p.y}">${t.text}</text>`);
  }
  out.push(`</g>`);
  out.push(`</g>`);
  out.push(`</svg>`);
  return out.join("\n") + "\n";
}
