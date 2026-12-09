import { z } from 'zod';

export const FLOOR_PLAN_OBJECT_TYPES = [
  'BOOKABLE_SEAT',
  'NORMAL_CHAIR',
  'SINGLE_TABLE',
  'DOUBLE_TABLE',
  'FOUR_PERSON_TABLE',
  'WALL',
  'DOOR',
  'WINDOW',
  'BOOKSHELF',
  'RECEPTION_DESK',
  'WASHROOM',
  'AC',
  'FAN',
  'CCTV',
  'COMPUTER',
  'PILLAR',
  'STAIRS',
  'PLANT',
  'CUSTOM_RECTANGLE',
  'CUSTOM_CIRCLE',
  'CUSTOM_LINE',
  'TEXT_LABEL',
  'CUSTOM_IMAGE',
] as const;

export type FloorPlanObjectType = (typeof FLOOR_PLAN_OBJECT_TYPES)[number];

export const createFloorSchema = z.object({
  name: z.string().trim().min(1, 'Floor name is required').max(80),
  level: z.coerce.number().int().min(-10).max(100).default(0),
});

export const updateFloorSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  level: z.coerce.number().int().min(-10).max(100).optional(),
});

export const floorPlanObjectInputSchema = z.object({
  id: z.string().uuid().optional(),
  seatId: z.string().uuid().nullable().optional(),
  type: z.enum(FLOOR_PLAN_OBJECT_TYPES),
  name: z.string().trim().min(1).max(120),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(4).max(5000),
  height: z.number().finite().min(4).max(5000),
  rotation: z.number().finite().min(-360).max(360).default(0),
  color: z.string().trim().max(32).nullable().optional(),
  borderColor: z.string().trim().max(32).nullable().optional(),
  layerIndex: z.number().int().min(0).max(10000).default(0),
  isLocked: z.boolean().default(false),
  groupId: z.string().uuid().nullable().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
});

export const saveFloorPlanSchema = z.object({
  canvasWidth: z.number().int().min(400).max(10000).default(1600),
  canvasHeight: z.number().int().min(300).max(10000).default(1000),
  gridSize: z.number().int().min(5).max(200).default(20),
  snapToGrid: z.boolean().default(true),
  backgroundOpacity: z.number().min(0).max(1).default(0.4),
  backgroundImageUrl: z.string().max(512).nullable().optional(),
  objects: z.array(floorPlanObjectInputSchema).max(2000),
});

export const createSeatObjectSchema = z.object({
  floorId: z.string().uuid(),
  seatNumber: z.coerce.number().int().min(1).max(999999).optional(),
  x: z.number().finite().default(100),
  y: z.number().finite().default(100),
  width: z.number().finite().min(24).max(400).default(76),
  height: z.number().finite().min(24).max(400).default(64),
  rotation: z.number().finite().default(0),
  layerIndex: z.number().int().default(10),
});

export const convertChairToSeatSchema = z.object({
  objectId: z.string().uuid(),
  seatNumber: z.coerce.number().int().min(1).max(999999).optional(),
});

export const restoreSeatToFloorPlanSchema = z.object({
  seatId: z.string().uuid(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  width: z.number().finite().min(24).max(400).optional(),
  height: z.number().finite().min(24).max(400).optional(),
  rotation: z.number().finite().optional(),
  layerIndex: z.number().int().optional(),
});

export const restoreMissingSeatsSchema = z.object({
  seatIds: z.array(z.string().uuid()).max(500).optional(),
});

export type FloorPlanObjectInput = z.infer<typeof floorPlanObjectInputSchema>;
export type SaveFloorPlanInput = z.infer<typeof saveFloorPlanSchema>;
export type CreateFloorInput = z.infer<typeof createFloorSchema>;
export type UpdateFloorInput = z.infer<typeof updateFloorSchema>;
export type CreateSeatObjectInput = z.infer<typeof createSeatObjectSchema>;
export type ConvertChairToSeatInput = z.infer<typeof convertChairToSeatSchema>;
export type RestoreSeatToFloorPlanInput = z.infer<typeof restoreSeatToFloorPlanSchema>;
export type RestoreMissingSeatsInput = z.infer<typeof restoreMissingSeatsSchema>;
