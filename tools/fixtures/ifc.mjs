// Minimal IFC (STEP physical file) writer for the fixture set: one storey with walls (with
// opening elements), doors, windows and named spaces. IFC is Z-up with Y to the north:
// plan (x, y) is written as (x, -y) times the unit factor.
import { len, sub, unit } from "./drawing.mjs";

const B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** Deterministic 22-character IFC GlobalId. */
function guid(n) {
  let s = "";
  let v = n * 2654435761 + 12345;
  for (let i = 0; i < 21; i++) {
    s = B64[v % 64] + s;
    v = Math.floor(v / 64) + i * 7919;
  }
  return "1" + s.slice(0, 21);
}

/** STEP string literal; non-ASCII characters as \X2\HHHH\X0\. */
function str(s) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === "'") out += "''";
    else if (ch === "\\") out += "\\\\";
    else if (c > 126) out += `\\X2\\${c.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
    else out += ch;
  }
  return `'${out}'`;
}
const num = (v) => {
  const s = (Math.round(v * 1e6) / 1e6).toString();
  return s.includes(".") || s.includes("e") ? s : `${s}.`;
};

/**
 * @param opt.schema  "IFC4" | "IFC2X3"
 * @param opt.unit    file units per metre (1 = metre, 1000 = millimetre)
 */
export function planToIfc(plan, opt) {
  const k = opt.unit;
  const ifc4 = opt.schema === "IFC4";
  const lines = [];
  let id = 0;
  let g = 0;
  const e = (body) => {
    id += 1;
    lines.push(`#${id}=${body};`);
    return `#${id}`;
  };
  const G = () => str(guid(++g));
  const pt3 = (x, y, z) => e(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
  const pt2 = (x, y) => e(`IFCCARTESIANPOINT((${num(x)},${num(y)}))`);
  const dir3 = (x, y, z) => e(`IFCDIRECTION((${num(x)},${num(y)},${num(z)}))`);

  const person = e(`IFCPERSON($,'ev3d',$,$,$,$,$,$)`);
  const org = e(`IFCORGANIZATION($,'ev3d',$,$,$)`);
  const po = e(`IFCPERSONANDORGANIZATION(${person},${org},$)`);
  const app = e(`IFCAPPLICATION(${org},'1.0','ev3d fixtures','ev3d')`);
  const oh = e(`IFCOWNERHISTORY(${po},${app},$,.ADDED.,$,$,$,1796428800)`);
  const lengthUnit =
    k === 1000
      ? e(`IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)`)
      : e(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`);
  const units = e(
    `IFCUNITASSIGNMENT((${lengthUnit},${e(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`)},${e(
      `IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`,
    )},${e(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`)}))`,
  );
  const origin = pt3(0, 0, 0);
  const zDir = dir3(0, 0, 1);
  const xDir = dir3(1, 0, 0);
  const world = e(`IFCAXIS2PLACEMENT3D(${origin},${zDir},${xDir})`);
  const ctx = e(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const project = e(`IFCPROJECT(${G()},${oh},${str(plan.name)},$,$,$,$,(${ctx}),${units})`);
  const sitePl = e(`IFCLOCALPLACEMENT($,${world})`);
  const site = e(`IFCSITE(${G()},${oh},'Arsa',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = e(`IFCLOCALPLACEMENT(${sitePl},${world})`);
  const building = e(`IFCBUILDING(${G()},${oh},'Bina',$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  const storeyPl = e(`IFCLOCALPLACEMENT(${bldPl},${world})`);
  const storey = e(
    `IFCBUILDINGSTOREY(${G()},${oh},'Zemin kat',$,$,${storeyPl},$,$,.ELEMENT.,${num(0)})`,
  );
  e(`IFCRELAGGREGATES(${G()},${oh},$,$,${project},(${site}))`);
  e(`IFCRELAGGREGATES(${G()},${oh},$,$,${site},(${building}))`);
  e(`IFCRELAGGREGATES(${G()},${oh},$,$,${building},(${storey}))`);

  /** Box extruded up from z = 0 in a local frame: rectangle centred at (cx, 0), w × t. */
  const box = (cx, w, t, h) => {
    const prof = e(
      `IFCRECTANGLEPROFILEDEF(.AREA.,$,${e(`IFCAXIS2PLACEMENT2D(${pt2(cx, 0)},$)`)},${num(w)},${num(t)})`,
    );
    const solid = e(`IFCEXTRUDEDAREASOLID(${prof},${world},${zDir},${num(h)})`);
    const rep = e(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${solid}))`);
    return e(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
  };

  const contained = [];
  const wallType = ifc4 ? "IFCWALL" : "IFCWALLSTANDARDCASE";
  for (const w of plan.walls) {
    const u = unit(sub(w.b, w.a));
    const L = len(sub(w.b, w.a));
    const t = w.thickness;
    const place = e(
      `IFCAXIS2PLACEMENT3D(${pt3(w.a.x * k, -w.a.y * k, 0)},${zDir},${dir3(u.x, -u.y, 0)})`,
    );
    const wallPl = e(`IFCLOCALPLACEMENT(${storeyPl},${place})`);
    // Ends extended by t/2 so walls overlap at corners and T-junctions.
    const shape = box((L / 2) * k, (L + t) * k, t * k, w.height * k);
    const wall = e(
      `${wallType}(${G()},${oh},${str(`Duvar ${w.id}`)},$,$,${wallPl},${shape},$${ifc4 ? ",.STANDARD." : ""})`,
    );
    contained.push(wall);

    for (const o of plan.openings.filter((x) => x.wallId === w.id)) {
      const op = e(
        `IFCAXIS2PLACEMENT3D(${pt3((o.offset - o.width / 2) * k, 0, o.sill * k)},${zDir},${xDir})`,
      );
      const opPl = e(`IFCLOCALPLACEMENT(${wallPl},${op})`);
      const opShape = box((o.width / 2) * k, o.width * k, (t + 0.1) * k, o.height * k);
      const opening = e(
        `IFCOPENINGELEMENT(${G()},${oh},'Bosluk',$,$,${opPl},${opShape},$${ifc4 ? ",.OPENING." : ""})`,
      );
      e(`IFCRELVOIDSELEMENT(${G()},${oh},$,$,${wall},${opening})`);
      if (o.type === "passage") continue;
      const isWindow = o.type === "window";
      const fillPl = e(`IFCLOCALPLACEMENT(${opPl},${world})`);
      const fillShape = box(
        (o.width / 2) * k,
        o.width * k,
        (isWindow ? 0.06 : 0.04) * k,
        o.height * k,
      );
      const H = num(o.height * k);
      const W = num(o.width * k);
      const fill = isWindow
        ? e(
            `IFCWINDOW(${G()},${oh},'Pencere',$,$,${fillPl},${fillShape},$,${H},${W}${ifc4 ? ",.WINDOW.,.SINGLE_PANEL.,$" : ""})`,
          )
        : e(
            `IFCDOOR(${G()},${oh},'Kapi',$,$,${fillPl},${fillShape},$,${H},${W}${ifc4 ? ",.DOOR.,.SINGLE_SWING_LEFT.,$" : ""})`,
          );
      e(`IFCRELFILLSELEMENT(${G()},${oh},$,$,${opening},${fill})`);
      contained.push(fill);
    }
  }
  e(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G()},${oh},$,$,(${contained.join(",")}),${storey})`);

  const spaces = [];
  for (const r of plan.rooms) {
    const pts = [...r.polygon, r.polygon[0]].map((p) => pt2(p.x * k, -p.y * k));
    const curve = e(`IFCPOLYLINE((${pts.join(",")}))`);
    const prof = e(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${curve})`);
    const solid = e(`IFCEXTRUDEDAREASOLID(${prof},${world},${zDir},${num(2.5 * k)})`);
    const rep = e(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${solid}))`);
    const shape = e(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
    const spPl = e(`IFCLOCALPLACEMENT(${storeyPl},${world})`);
    spaces.push(
      e(
        ifc4
          ? `IFCSPACE(${G()},${oh},${str(r.id)},$,$,${spPl},${shape},${str(r.name)},.ELEMENT.,.SPACE.,$)`
          : `IFCSPACE(${G()},${oh},${str(r.id)},$,$,${spPl},${shape},${str(r.name)},.ELEMENT.,.INTERNAL.,$)`,
      ),
    );
  }
  if (spaces.length) e(`IFCRELAGGREGATES(${G()},${oh},$,$,${storey},(${spaces.join(",")}))`);

  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
    `FILE_NAME(${str(`${plan.id}.ifc`)},'2026-12-12T00:00:00',('ev3d'),('ev3d'),'ev3d','ev3d fixtures','');`,
    `FILE_SCHEMA(('${opt.schema}'));`,
    "ENDSEC;",
    "DATA;",
    ...lines,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}
