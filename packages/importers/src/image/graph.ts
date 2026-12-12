import type { Raster } from "./raster";

/** A straight wall candidate in image pixels. */
export interface PxSegment {
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** Stroke thickness (px). */
  thickness: number;
}

const OFFS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
] as const;

/** Number of 0→1 transitions around the 8-neighbourhood: 1 = end, 2 = line, ≥3 = junction. */
function crossing(sk: Uint8Array, w: number, i: number): number {
  const x = i % w;
  const y = (i - x) / w;
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const [ax, ay] = OFFS[k]!;
    const [bx, by] = OFFS[(k + 1) % 8]!;
    const a = sk[(y + ay) * w + x + ax]!;
    const b = sk[(y + by) * w + x + bx]!;
    if (!a && b) n++;
  }
  return n;
}

function neighbours(sk: Uint8Array, w: number, i: number): number[] {
  const x = i % w;
  const y = (i - x) / w;
  const out: number[] = [];
  // 4-neighbours first so walks prefer straight steps.
  for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) {
    const [dx, dy] = OFFS[k]!;
    const j = (y + dy) * w + x + dx;
    if (sk[j]) out.push(j);
  }
  return out;
}

/** Ramer–Douglas–Peucker on a pixel path. */
export function simplify(
  points: { x: number; y: number }[],
  epsilon: number,
): { x: number; y: number }[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const a = points[s]!;
    const b = points[e]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1;
    let best = -1;
    let bestD = epsilon;
    for (let i = s + 1; i < e; i++) {
      const p = points[i]!;
      const d = Math.abs(dy * (p.x - a.x) - dx * (p.y - a.y)) / L;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Skeleton → straight segments. Junction pixel clusters become shared nodes (their centroid),
 * paths between nodes are simplified with Douglas–Peucker, short dangling spurs are pruned and
 * each segment's thickness is the median of 2 × distance transform along it.
 */
export function skeletonSegments(
  skeleton: Raster,
  dist: Float32Array,
  opts: { epsilon?: number; minLength?: number } = {},
): PxSegment[] {
  const { width: w, height: h } = skeleton;
  const sk = new Uint8Array(skeleton.data);
  // Clear the border so neighbour lookups stay inside the image.
  for (let x = 0; x < w; x++) sk[x] = sk[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) sk[y * w] = sk[y * w + w - 1] = 0;

  const isNode = new Uint8Array(w * h);
  const cn = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!sk[i]) continue;
    cn[i] = crossing(sk, w, i);
    if (cn[i] !== 2) isNode[i] = 1;
  }
  // Cluster adjacent junction pixels into one node.
  const nodeId = new Int32Array(w * h).fill(-1);
  const nodes: { x: number; y: number; end: boolean }[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!isNode[i] || nodeId[i]! >= 0) continue;
    const id = nodes.length;
    const stack = [i];
    nodeId[i] = id;
    let sx = 0;
    let sy = 0;
    let n = 0;
    let end = true;
    while (stack.length) {
      const j = stack.pop()!;
      sx += j % w;
      sy += Math.floor(j / w);
      n++;
      if (cn[j]! >= 3) end = false;
      for (const k of neighbours(sk, w, j)) {
        if (isNode[k] && nodeId[k]! < 0 && (cn[k]! >= 3 || cn[j]! >= 3)) {
          nodeId[k] = id;
          stack.push(k);
        }
      }
    }
    nodes.push({ x: sx / n, y: sy / n, end: end && n === 1 });
  }

  type Path = { pts: { x: number; y: number }[]; from: number; to: number; pixels: number[] };
  const paths: Path[] = [];
  const visited = new Uint8Array(w * h);
  const walk = (startNode: number, startPixel: number, first: number) => {
    const pts = [nodes[startNode]!, { x: first % w, y: Math.floor(first / w) }];
    const pixels = [first];
    let prev = startPixel;
    let cur = first;
    visited[cur] = 1;
    for (;;) {
      if (isNode[cur]) {
        paths.push({
          pts: [...pts.slice(0, -1), nodes[nodeId[cur]!]!],
          from: startNode,
          to: nodeId[cur]!,
          pixels,
        });
        return;
      }
      let next = -1;
      for (const k of neighbours(sk, w, cur)) {
        if (k === prev) continue;
        if (isNode[k] && nodeId[k] !== startNode) {
          next = k;
          break;
        }
        if (isNode[k]) continue;
        if (!visited[k]) {
          next = k;
          break;
        }
      }
      if (next < 0) {
        // Dead end inside a path (should not happen) or a closed loop back to the start.
        const back = neighbours(sk, w, cur).find((k) => isNode[k] && nodeId[k] === startNode);
        if (back !== undefined && pixels.length > 2) {
          pts.push(nodes[startNode]!);
          paths.push({ pts, from: startNode, to: startNode, pixels });
        }
        return;
      }
      if (!isNode[next]) visited[next] = 1;
      pixels.push(next);
      pts.push({ x: next % w, y: Math.floor(next / w) });
      prev = cur;
      cur = next;
    }
  };
  for (let i = 0; i < w * h; i++) {
    if (!isNode[i]) continue;
    for (const k of neighbours(sk, w, i)) {
      if (isNode[k]) {
        if (nodeId[k] !== nodeId[i] && nodeId[k]! > nodeId[i]!) {
          paths.push({
            pts: [nodes[nodeId[i]!]!, nodes[nodeId[k]!]!],
            from: nodeId[i]!,
            to: nodeId[k]!,
            pixels: [],
          });
        }
        continue;
      }
      if (!visited[k]) walk(nodeId[i]!, i, k);
    }
  }
  // Closed loops without any node (e.g. a lone rectangle): start anywhere.
  for (let i = 0; i < w * h; i++) {
    if (!sk[i] || isNode[i] || visited[i]) continue;
    isNode[i] = 1;
    nodeId[i] = nodes.length;
    nodes.push({ x: i % w, y: Math.floor(i / w), end: false });
    for (const k of neighbours(sk, w, i)) if (!visited[k] && !isNode[k]) walk(nodeId[i]!, i, k);
  }

  const thicknessAt = (pixels: number[]) => {
    if (!pixels.length) return 0;
    const vals = pixels.map((p) => dist[p]!).sort((a, b) => a - b);
    return 2 * vals[Math.floor(vals.length / 2)]!;
  };
  const epsilon = opts.epsilon ?? 2;
  const out: PxSegment[] = [];
  for (const p of paths) {
    const t = Math.max(1, thicknessAt(p.pixels));
    const length = p.pixels.length + 1;
    const dangling = nodes[p.from]!.end || nodes[p.to]!.end;
    // Spurs: short branches hanging off a junction (wall corners, blob ends).
    // A spur stays inside the stroke it hangs from: shorter than ~1.6 × that stroke's half-width
    // at the junction. A real stub (wall piece beside a doorway) sticks out further.
    if (dangling && !(nodes[p.from]!.end && nodes[p.to]!.end)) {
      const j = nodes[p.from]!.end ? nodes[p.to]! : nodes[p.from]!;
      const dj = dist[Math.round(j.y) * w + Math.round(j.x)] ?? t / 2;
      if (length < Math.max(6, dj * 1.6 + 2)) continue;
    }
    const simple = simplify(p.pts, Math.max(epsilon, t * 0.25));
    for (let i = 0; i + 1 < simple.length; i++) {
      const a = simple[i]!;
      const b = simple[i + 1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < (opts.minLength ?? 3)) continue;
      out.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, thickness: t });
    }
  }
  return out;
}
