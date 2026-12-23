import {
  dot,
  insetRoomPolygon,
  lineIntersection,
  labelPoint,
  lerp,
  pointInPolygon,
  pointSegmentDistance,
  sub,
  floorBounds,
  standingSpot,
  type Floor,
  type RoomType,
  type Vec2,
} from "@ev3d/plan-core";

export const EYE_HEIGHT = 1.65;

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS = ["maket-kd", "kusbakisi", "salon", "mutfak"] as const;
export type CameraPresetName = (typeof CAMERA_PRESETS)[number];

export function isCameraPreset(name: string | null): name is CameraPresetName {
  return CAMERA_PRESETS.includes(name as CameraPresetName);
}

/**
 * Fixed cameras for visual QA. "maket-kd" looks at the house from the north-east (north is −z),
 * "kusbakisi" straight down, "salon"/"mutfak" stand at eye height in that room's corner.
 */
export function cameraPose(floor: Floor, preset: CameraPresetName): CameraPose {
  const { min, max } = floorBounds(floor);
  const cx = (min.x + max.x) / 2;
  const cz = (min.y + max.y) / 2;
  const span = Math.max(max.x - min.x, max.y - min.y, 4);

  if (preset === "maket-kd") {
    return { position: [cx + span * 0.75, span * 1.1, cz - span * 0.9], target: [cx, 0, cz] };
  }
  if (preset === "kusbakisi") {
    // A tiny z offset keeps OrbitControls' up vector well defined.
    return { position: [cx, span * 1.6, cz + 0.001], target: [cx, 0, cz] };
  }
  const type: RoomType = preset === "salon" ? "living" : "kitchen";
  const room = floor.rooms.find((r) => r.type === type) ?? floor.rooms[0];
  if (!room) return cameraPose(floor, "maket-kd");
  const inner = insetRoomPolygon(room.polygon, floor.walls);
  const center = labelPoint(inner);
  // Stand near the inner corner farthest from the center and look across the room.
  const corner = inner.reduce((best, p) =>
    Math.hypot(p.x - center.x, p.y - center.y) > Math.hypot(best.x - center.x, best.y - center.y)
      ? p
      : best,
  );
  const eye = lerp(center, corner, 0.65);
  const look = lerp(corner, center, 1.6);
  return { position: [eye.x, EYE_HEIGHT, eye.y], target: [look.x, 1.2, look.y] };
}

/** Field of view per mode. Top view uses a narrow lens so it reads like a flat plan. */
export const MODE_FOV = { orbit: 50, top: 8, walk: 70 } as const;

/** Camera distance that fits the whole plan in a top-down view with the given vertical fov. */
export function topViewDistance(floor: Floor, fovDeg: number, aspect = 1): number {
  const { min, max } = floorBounds(floor);
  const half = Math.max((max.y - min.y) / 2, (max.x - min.x) / 2 / Math.max(aspect, 0.1), 2);
  return (half / Math.tan((fovDeg * Math.PI) / 360)) * 1.15;
}

/**
 * Where walking starts: the middle of the room the orbit camera is looking at (or the living
 * room), facing the same way the camera faces.
 */
export function walkSpawn(
  floor: Floor,
  target: { x: number; z: number },
  viewDir: { x: number; z: number },
  /** Footprints of the furniture in the way. */
  obstacles: readonly (readonly Vec2[])[] = [],
): { x: number; z: number; yaw: number } {
  const p = { x: target.x, y: target.z };
  const room =
    floor.rooms.find((r) => pointInPolygon(p, r.polygon)) ??
    floor.rooms.find((r) => r.type === "living") ??
    floor.rooms[0];
  const inside = room && insetRoomPolygon(room.polygon, floor.walls);
  const spot = inside ? standingSpot(inside, obstacles, labelPoint(inside)) : p;
  const len = Math.hypot(viewDir.x, viewDir.z);
  const yaw = len < 1e-6 ? 0 : Math.atan2(-viewDir.x / len, -viewDir.z / len);
  return { x: spot.x, z: spot.y, yaw: inside ? openYaw(inside, spot, yaw) : yaw };
}

/** Nobody wants to start with a wall right in front of them. */
const MIN_VIEW = 1.9;

/** The wanted heading, or the most open one close to it when that faces a near wall. */
function openYaw(room: readonly Vec2[], from: Vec2, wanted: number): number {
  const view = (yaw: number) => {
    const dir = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
    let near = Infinity;
    room.forEach((a, i) => {
      const b = room[(i + 1) % room.length]!;
      const hit = lineIntersection(from, dir, a, sub(b, a));
      if (!hit || pointSegmentDistance(hit, a, b).dist > 1e-6) return;
      const d = dot(sub(hit, from), dir);
      if (d > 0) near = Math.min(near, d);
    });
    return near;
  };
  if (view(wanted) >= MIN_VIEW) return wanted;
  let best = wanted;
  let bestScore = -Infinity;
  for (let i = 0; i < 24; i++) {
    const yaw = wanted + (i * Math.PI) / 12;
    const score = Math.min(view(yaw), 5) + Math.cos(yaw - wanted);
    if (score > bestScore) [best, bestScore] = [yaw, score];
  }
  return Math.atan2(Math.sin(best), Math.cos(best));
}
