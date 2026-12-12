import { labelPoint, polygonArea, type Room } from "@ev3d/plan-core";

export interface LampSpec {
  roomId: string;
  x: number;
  y: number;
  z: number;
  /** Luminous intensity in candela at full level (three.js physical point light units). */
  candela: number;
  /** Radius beyond which the light has no effect (m). */
  distance: number;
}

/** Target illuminance for general room light, lumens per m² (≈ lux). */
const LUMENS_PER_M2 = 150;
const MIN_LUMENS = 600;
const MAX_LUMENS = 3000;

/** One ceiling lamp per room, at a point guaranteed to be inside the room (L shapes included). */
export function roomLamps(rooms: readonly Room[], ceilingHeight: number): LampSpec[] {
  return rooms.map((room) => {
    const p = labelPoint(room.polygon);
    const area = Math.abs(polygonArea(room.polygon));
    const lumens = Math.min(MAX_LUMENS, Math.max(MIN_LUMENS, area * LUMENS_PER_M2));
    const extent = Math.sqrt(area);
    return {
      roomId: room.id,
      x: p.x,
      y: ceilingHeight - 0.12,
      z: p.y,
      candela: lumens / (4 * Math.PI),
      // Short reach: lamps cast no shadows, so a long range leaks through walls onto the ground.
      distance: Math.max(3, extent * 1.1),
    };
  });
}
