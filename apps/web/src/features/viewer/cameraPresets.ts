import {
  insetRoomPolygon,
  labelPoint,
  lerp,
  wallBounds,
  type Floor,
  type RoomType,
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
  const { min, max } = wallBounds(floor.walls);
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
