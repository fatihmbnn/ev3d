import { z } from "zod";

export const Vec2 = z.object({ x: z.number(), y: z.number() });

export const Wall = z.object({
  id: z.string(),
  a: Vec2, // start (m)
  b: Vec2, // end (m)
  thickness: z.number().default(0.2), // interior 0.1–0.15, exterior 0.2–0.3
  height: z.number().default(2.7),
  /** "railing" is a low balcony/terrace parapet: it closes a room but is drawn as a railing. */
  kind: z.enum(["exterior", "interior", "railing"]).default("interior"),
  confidence: z.number().min(0).max(1).optional(), // importer confidence
});

export const Opening = z.object({
  id: z.string(),
  wallId: z.string(),
  type: z.enum(["door", "window", "passage", "sliding_door", "balcony_door"]),
  offset: z.number(), // distance from wall.a to the opening center (m)
  width: z.number(),
  height: z.number(),
  sill: z.number().default(0), // height above floor (windows ~0.9)
  swing: z.enum(["left", "right", "none"]).default("none"),
  swingSide: z.enum(["front", "back"]).default("front"),
  confidence: z.number().min(0).max(1).optional(),
});

export const RoomType = z.enum([
  "living",
  "kitchen",
  "bedroom",
  "bathroom",
  "wc",
  "hall",
  "balcony",
  "storage",
  "other",
]);

export const Room = z.object({
  id: z.string(),
  name: z.string(),
  type: RoomType,
  /** Closed polygon, counter-clockwise in the math convention (positive shoelace area). */
  polygon: z.array(Vec2),
  floorMaterial: z.string().default("parquet_oak"),
  wallMaterial: z.string().default("paint_white"),
  ceilingHeight: z.number().optional(),
});

export const FurnitureInstance = z.object({
  id: z.string(),
  catalogId: z.string(),
  position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  rotationY: z.number(), // radians
  scale: z.number().default(1),
  /** Extra factor on the width (local X): a wardrobe or counter fitted to the drawn length. */
  stretch: z.number().positive().optional(),
  materialOverrides: z.record(z.string(), z.string()).default({}),
  roomId: z.string().optional(),
  /** Locked items cannot be moved, rotated or deleted until unlocked. */
  locked: z.boolean().optional(),
});

export const PlanSource = z.object({
  format: z.enum(["image", "pdf", "dxf", "dwg", "ifc", "svg", "glb", "manual"]),
  fileName: z.string(),
  backgroundImage: z.string().optional(),
  pixelsPerMeter: z.number().optional(),
  imageTransform: z.object({ x: z.number(), y: z.number(), rotation: z.number() }).optional(),
  /**
   * A 3D model shown as it is instead of generated walls (GLB/OBJ, or IFC in "model" mode).
   * The file is kept in the browser (IndexedDB) under `key`; it is scaled by `unitScale` and
   * then moved by `offset` (m) so its floor is at y = 0 and its footprint starts at x = z = 0.
   */
  model: z
    .object({
      key: z.string(),
      fileName: z.string(),
      unitScale: z.number(),
      offset: z.object({ x: z.number(), y: z.number(), z: z.number() }),
      /** Size after scaling (m). */
      size: z.object({ x: z.number(), y: z.number(), z: z.number() }),
    })
    .optional(),
});

export const Floor = z.object({
  id: z.string(),
  name: z.string(),
  elevation: z.number().default(0),
  walls: z.array(Wall),
  openings: z.array(Opening),
  rooms: z.array(Room),
  furniture: z.array(FurnitureInstance),
});

export const Plan = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  source: PlanSource,
  floors: z.array(Floor).min(1),
  settings: z.object({
    defaultWallHeight: z.number().default(2.7),
    northAngle: z.number().default(0),
    timeOfDay: z.number().default(14),
  }),
});

export type Vec2 = z.infer<typeof Vec2>;
export type Wall = z.infer<typeof Wall>;
export type Opening = z.infer<typeof Opening>;
export type RoomType = z.infer<typeof RoomType>;
export type Room = z.infer<typeof Room>;
export type FurnitureInstance = z.infer<typeof FurnitureInstance>;
export type PlanSource = z.infer<typeof PlanSource>;
export type Floor = z.infer<typeof Floor>;
export type Plan = z.infer<typeof Plan>;
/** Plan as accepted by the parser (fields with defaults are optional). */
export type PlanInput = z.input<typeof Plan>;
