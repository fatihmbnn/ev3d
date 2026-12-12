import type { IfcElement, IfcStorey } from "./toPlan";

/**
 * The parts of the web-ifc module this reader uses. The caller passes the module in (browser:
 * `import("web-ifc")` with the wasm served locally; tests: the Node build), so this package
 * stays free of bundler specifics.
 */
export interface WebIfcModule {
  IFCWALL: number;
  IFCWALLSTANDARDCASE: number;
  IFCDOOR: number;
  IFCWINDOW: number;
  IFCOPENINGELEMENT: number;
  IFCSPACE: number;
  IFCBUILDINGSTOREY: number;
  IFCRELFILLSELEMENT: number;
}

interface Vec {
  size(): number;
  get(i: number): number;
}
interface PlacedGeometry {
  geometryExpressID: number;
  flatTransformation: number[];
  color: { x: number; y: number; z: number; w: number };
}
interface FlatMesh {
  expressID: number;
  geometries: { size(): number; get(i: number): PlacedGeometry };
}
interface Geometry {
  GetVertexData(): number;
  GetVertexDataSize(): number;
  GetIndexData(): number;
  GetIndexDataSize(): number;
  delete?(): void;
}
/** web-ifc IfcAPI methods used here. */
export interface IfcApiLike {
  OpenModel(data: Uint8Array, settings?: Record<string, unknown>): number;
  CloseModel(modelID: number): void;
  GetModelSchema(modelID: number): string;
  GetLineIDsWithType(modelID: number, type: number): Vec;
  GetLine(modelID: number, id: number, flatten?: boolean): Record<string, unknown>;
  StreamMeshes(modelID: number, ids: number[], cb: (mesh: FlatMesh) => void): void;
  StreamAllMeshes(modelID: number, cb: (mesh: FlatMesh) => void): void;
  GetGeometry(modelID: number, id: number): Geometry;
  GetVertexArray(ptr: number, size: number): Float32Array;
  GetIndexArray(ptr: number, size: number): Uint32Array;
}

const ids = (api: IfcApiLike, m: number, type: number) => {
  const v = api.GetLineIDsWithType(m, type);
  const out: number[] = [];
  for (let i = 0; i < v.size(); i++) out.push(v.get(i));
  return out;
};
const val = (x: unknown): unknown =>
  x && typeof x === "object" && "value" in (x as Record<string, unknown>)
    ? (x as { value: unknown }).value
    : x;
const text = (x: unknown) => (typeof val(x) === "string" ? (val(x) as string) : "");

/** World-space triangles of one element (web-ifc gives Y up metres). */
export interface IfcMeshPart {
  expressID: number;
  /** xyz per vertex, world space. */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  color: [number, number, number, number];
}

/** Streams every mesh of the given elements (or of the whole model) in world coordinates. */
export function streamIfcMeshes(
  api: IfcApiLike,
  m: number,
  cb: (part: IfcMeshPart) => void,
  only?: number[],
) {
  const handle = (mesh: FlatMesh) => {
    for (let g = 0; g < mesh.geometries.size(); g++) {
      const pg = mesh.geometries.get(g);
      const geo = api.GetGeometry(m, pg.geometryExpressID);
      const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
      const idx = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
      const T = pg.flatTransformation;
      const n = v.length / 6;
      const positions = new Float32Array(n * 3);
      const normals = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const x = v[i * 6]!;
        const y = v[i * 6 + 1]!;
        const z = v[i * 6 + 2]!;
        positions[i * 3] = T[0]! * x + T[4]! * y + T[8]! * z + T[12]!;
        positions[i * 3 + 1] = T[1]! * x + T[5]! * y + T[9]! * z + T[13]!;
        positions[i * 3 + 2] = T[2]! * x + T[6]! * y + T[10]! * z + T[14]!;
        const nx = v[i * 6 + 3]!;
        const ny = v[i * 6 + 4]!;
        const nz = v[i * 6 + 5]!;
        normals[i * 3] = T[0]! * nx + T[4]! * ny + T[8]! * nz;
        normals[i * 3 + 1] = T[1]! * nx + T[5]! * ny + T[9]! * nz;
        normals[i * 3 + 2] = T[2]! * nx + T[6]! * ny + T[10]! * nz;
      }
      cb({
        expressID: mesh.expressID,
        positions,
        normals,
        indices: Uint32Array.from(idx),
        color: [pg.color.x, pg.color.y, pg.color.z, pg.color.w],
      });
      geo.delete?.();
    }
  };
  if (only) api.StreamMeshes(m, only, handle);
  else api.StreamAllMeshes(m, handle);
}

export interface IfcReadResult {
  schema: string;
  elements: IfcElement[];
  storeys: IfcStorey[];
}

/**
 * Reads walls, doors, windows, empty openings and spaces of an open model as plan footprints.
 * Storey elevations are converted to metres with the factor web-ifc used for the geometry,
 * estimated from the first storey that has walls.
 */
export function readIfcElements(api: IfcApiLike, W: WebIfcModule, m: number): IfcReadResult {
  const kindOf = new Map<number, IfcElement["kind"]>();
  const add = (type: number, kind: IfcElement["kind"]) => {
    for (const id of ids(api, m, type)) kindOf.set(id, kind);
  };
  add(W.IFCWALL, "wall");
  add(W.IFCWALLSTANDARDCASE, "wall");
  add(W.IFCDOOR, "door");
  add(W.IFCWINDOW, "window");
  add(W.IFCSPACE, "space");
  // Openings filled by a door or window are represented by the filling element.
  const filled = new Set<number>();
  for (const id of ids(api, m, W.IFCRELFILLSELEMENT)) {
    const rel = api.GetLine(m, id);
    const op = val(rel.RelatingOpeningElement);
    if (typeof op === "number") filled.add(op);
  }
  for (const id of ids(api, m, W.IFCOPENINGELEMENT)) if (!filled.has(id)) kindOf.set(id, "opening");

  const elements = new Map<number, IfcElement>();
  streamIfcMeshes(
    api,
    m,
    (part) => {
      const kind = kindOf.get(part.expressID);
      if (!kind) return;
      let el = elements.get(part.expressID);
      if (!el) {
        const line = api.GetLine(m, part.expressID);
        const name = kind === "space" ? text(line.LongName) || text(line.Name) : text(line.Name);
        const op = text(line.OperationType);
        el = {
          kind,
          id: part.expressID,
          name,
          pts: [],
          minY: Infinity,
          maxY: -Infinity,
          swing: /LEFT/.test(op) ? "left" : /RIGHT/.test(op) ? "right" : undefined,
        };
        elements.set(part.expressID, el);
      }
      const p = part.positions;
      for (let i = 0; i < p.length; i += 3) {
        el.pts.push({ x: p[i]!, y: p[i + 2]! });
        el.minY = Math.min(el.minY, p[i + 1]!);
        el.maxY = Math.max(el.maxY, p[i + 1]!);
      }
    },
    [...kindOf.keys()],
  );

  const rawStoreys = ids(api, m, W.IFCBUILDINGSTOREY).map((id) => {
    const s = api.GetLine(m, id);
    return {
      name: text(s.LongName) || text(s.Name) || "Kat",
      elevation: Number(val(s.Elevation)) || 0,
    };
  });
  // Storey elevations are in file units; geometry is in metres. Pick the factor (1, 0.01,
  // 0.001) that puts the storeys closest to the wall bases.
  const bases = [...elements.values()].filter((e) => e.kind === "wall").map((e) => e.minY);
  let factor = 1;
  if (rawStoreys.some((s) => s.elevation !== 0) && bases.length) {
    let bestErr = Infinity;
    for (const f of [1, 0.01, 0.001]) {
      const err = bases.reduce(
        (acc, b) => acc + Math.min(...rawStoreys.map((s) => Math.abs(s.elevation * f - b))),
        0,
      );
      if (err < bestErr - 1e-9) {
        bestErr = err;
        factor = f;
      }
    }
  }
  return {
    schema: api.GetModelSchema(m),
    elements: [...elements.values()],
    storeys: rawStoreys.map((s) => ({ name: s.name, elevation: s.elevation * factor })),
  };
}
