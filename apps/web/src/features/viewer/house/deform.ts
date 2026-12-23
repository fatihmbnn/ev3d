import type { BufferAttribute, BufferGeometry } from "three";
import { vertexTags } from "./buildGeometry";
import { OPEN_ANGLE, type JoineryPiece } from "./joinery";
import { LOW_WALL, sunk } from "./wallView";

/** Hidden vertices go below the ground: at height 0 they would flicker through the floor. */
export const HIDDEN_Y = -0.12;

/** Where the moving parts of the house are. Everything is optional: {} is the house at rest. */
export interface DeformState {
  /** Opening of a leaf by opening id: 0 closed … 1 as drawn (open). */
  open?: (openingId: string) => number;
  /** Build-up: how far the walls have risen at a plan point, 0 … 1 (may overshoot). */
  rise?: (x: number, z: number) => number;
  /** Build-up: how far a joinery piece is in place, 0 … 1 (may overshoot). */
  pop?: (piece: number) => number;
  /** Lowered walls: share left of what a wall has above LOW_WALL, 1 whole … 0 cut down. */
  keep?: (wallIndex: number) => number;
}

/** Height from which a joinery piece comes down into its opening during the build-up. */
const DROP = 0.9;

/**
 * Rewrites the vertices of one merged geometry from their positions at rest. The parts stay in
 * a single draw call; a floor has a few ten thousand vertices, well under a millisecond.
 */
export class Deformer {
  private readonly rest: Float32Array;
  private readonly restNormals: Float32Array;
  private readonly piece: Int16Array;
  private readonly base: Float32Array;

  constructor(
    readonly geometry: BufferGeometry,
    /** Joinery pieces; omitted for walls, whose labels are wall indices. */
    private readonly pieces?: readonly JoineryPiece[],
    private readonly wallIndex: ReadonlyMap<string, number> = new Map(),
  ) {
    this.rest = Float32Array.from(geometry.getAttribute("position").array);
    this.restNormals = Float32Array.from(geometry.getAttribute("normal").array);
    const n = this.rest.length / 3;
    const tags = vertexTags(geometry);
    this.piece = tags?.piece ?? new Int16Array(n).fill(-1);
    this.base = tags?.base ?? new Float32Array(n);
  }

  apply(state: DeformState) {
    const position = this.geometry.getAttribute("position") as BufferAttribute;
    const normal = this.geometry.getAttribute("normal") as BufferAttribute;
    const out = position.array as Float32Array;
    const outN = normal.array as Float32Array;
    const parts = this.pieces?.map((p, i) => partState(p, i, state, this.wallIndex));
    let turned = false;
    for (let i = 0, k = 0; i < this.piece.length; i++, k += 3) {
      let x = this.rest[k]!;
      let y = this.rest[k + 1]!;
      let z = this.rest[k + 2]!;
      const label = this.piece[i]!;
      const part = label >= 0 ? parts?.[label] : undefined;
      if (part?.motion) {
        const m = part.motion;
        const dx = x - m.x;
        const dz = z - m.z;
        x = m.x + dx * m.cos - dz * m.sin + m.tx;
        z = m.z + dx * m.sin + dz * m.cos + m.tz;
        const nx = this.restNormals[k]!;
        const nz = this.restNormals[k + 2]!;
        outN[k] = nx * m.cos - nz * m.sin;
        outN[k + 2] = nx * m.sin + nz * m.cos;
        turned = true;
      }
      if (part) {
        if (part.pop <= 0) y = HIDDEN_Y;
        else if (part.pop !== 1) {
          const c = part.center;
          const s = part.pop;
          x = c.x + (x - c.x) * s;
          y = c.y + (y - c.y) * s + DROP * Math.max(0, 1 - s);
          z = c.z + (z - c.z) * s;
        }
      } else if (state.rise) {
        const r = state.rise(x, z);
        y = r <= 0 ? HIDDEN_Y : y * r;
      }
      if (state.keep) {
        const keep = part ? part.keep : this.pieces || label < 0 ? 1 : state.keep(label);
        if (keep <= 0) {
          // Cut down: joinery ends just under the wall, whose cut face covers the frame, and
          // what starts above the cut (a lintel, a window head) is gone altogether.
          const h = part ? LOW_WALL - 0.02 : LOW_WALL;
          y = this.base[i]! >= h - 1e-3 ? HIDDEN_Y : Math.min(y, h);
        } else if (keep < 1 && y > LOW_WALL) y = sunk(y, keep);
      }
      out[k] = x;
      out[k + 1] = y;
      out[k + 2] = z;
    }
    position.needsUpdate = true;
    if (turned) normal.needsUpdate = true;
  }
}

interface PartState {
  center: JoineryPiece["center"];
  pop: number;
  keep: number;
  /** Turn about (x, z), then a shift. */
  motion?: { x: number; z: number; cos: number; sin: number; tx: number; tz: number };
}

function partState(
  p: JoineryPiece,
  index: number,
  state: DeformState,
  walls: ReadonlyMap<string, number>,
): PartState {
  const wall = walls.get(p.wallId);
  const out: PartState = {
    center: p.center,
    pop: state.pop?.(index) ?? 1,
    keep: state.keep && wall !== undefined ? state.keep(wall) : 1,
  };
  if (p.leaf && p.openingId !== undefined) {
    const closed = 1 - (state.open?.(p.openingId) ?? 1);
    if (p.leaf.kind === "swing") {
      const a = -p.leaf.sign * closed * OPEN_ANGLE;
      const { x, y } = p.leaf.hinge;
      out.motion = { x, z: y, cos: Math.cos(a), sin: Math.sin(a), tx: 0, tz: 0 };
    } else {
      const { x, y } = p.leaf.travel;
      out.motion = { x: 0, z: 0, cos: 1, sin: 0, tx: x * closed, tz: y * closed };
    }
  }
  return out;
}

/** Floor surfaces that open up from the middle of each room; the pattern stays where it is. */
export class FloorReveal {
  private readonly rest: Float32Array;
  private readonly piece: Int16Array;

  constructor(
    readonly geometry: BufferGeometry,
    /** Middle of each room, in the order the geometry was built from. */
    private readonly centers: readonly { x: number; y: number }[],
  ) {
    this.rest = Float32Array.from(geometry.getAttribute("position").array);
    this.piece = vertexTags(geometry)?.piece ?? new Int16Array(this.rest.length / 3).fill(-1);
  }

  /** `grown(i)`: 0 hidden … 1 whole floor of room i. */
  apply(grown: (room: number) => number) {
    const position = this.geometry.getAttribute("position") as BufferAttribute;
    const uv = this.geometry.getAttribute("uv") as BufferAttribute;
    const out = position.array as Float32Array;
    for (let i = 0, k = 0; i < this.piece.length; i++, k += 3) {
      const room = this.piece[i]!;
      const c = this.centers[room];
      const g = c ? grown(room) : 1;
      const x = this.rest[k]!;
      const z = this.rest[k + 2]!;
      out[k] = c ? c.x + (x - c.x) * g : x;
      out[k + 1] = g <= 0 ? HIDDEN_Y : this.rest[k + 1]!;
      out[k + 2] = c ? c.y + (z - c.y) * g : z;
      uv.setXY(i, out[k]!, -out[k + 2]!);
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
  }
}
