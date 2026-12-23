// Base plans shared by the fixture generators (tools/fixtures/bases.json + the 2+1 sample),
// as { id, name, walls, openings, rooms } in metres.
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

export const bases = JSON.parse(await readFile(join(here, "bases.json"), "utf8"));
const sample = JSON.parse(
  await readFile(join(root, "apps", "web", "public", "samples", "daire-2-1.json"), "utf8"),
);

const layouts = JSON.parse(await readFile(join(here, "layouts.json"), "utf8"));

/** [kind, x, y, front direction (deg, 0 = +y, 90 = +x), width, depth], centre in metres. */
const items = (list) =>
  list.map(([kind, x, y, rotation, w, d]) => ({ kind, x, y, rotation, w, d }));

/** The base plan of a variant, furnished from layouts.json when the variant draws symbols. */
export function planOf(variant) {
  const plan = plans[variant.base];
  if (!variant.symbols) return plan;
  const { furniture, labels } = layouts[variant.base];
  return { ...plan, furniture: items(furniture), labelSpots: labels };
}

const THICK = { exterior: 0.25, interior: 0.12, railing: 0.06 };

function fromCompact(key, b) {
  const walls = b.walls.map(([ax, ay, bx, by, kind], i) => ({
    id: `w${i}`,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    thickness: THICK[kind],
    height: kind === "railing" ? 1.05 : 2.7,
    kind,
  }));
  const openings = b.openings.map(([wi, type, offset, width, swing], i) => ({
    id: `o${i}`,
    wallId: `w${wi}`,
    type,
    offset,
    width,
    height: type === "window" ? 1.3 : 2.1,
    sill: type === "window" ? 0.9 : 0,
    swing,
    swingSide: "front",
  }));
  const rooms = b.rooms.map(([name, type, flat], i) => {
    const polygon = [];
    for (let k = 0; k < flat.length; k += 2) polygon.push({ x: flat[k], y: flat[k + 1] });
    return { id: `r${i}`, name, type, polygon };
  });
  return { id: key, name: b.name, walls, openings, rooms, furniture: items(b.furniture ?? []) };
}

function fromSample() {
  const f = sample.floors[0];
  return {
    id: "daire-2-1",
    name: sample.name,
    walls: f.walls,
    openings: f.openings,
    rooms: f.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, polygon: r.polygon })),
  };
}

export const plans = {
  "daire-2-1": fromSample(),
  ...Object.fromEntries(
    Object.entries(bases)
      .filter(([k]) => !k.startsWith("_") && k !== "variants")
      .map(([k, b]) => [k, fromCompact(k, b)]),
  ),
};
