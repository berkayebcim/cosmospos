import { z } from 'zod';
import { idSchema } from './common';

/** Phase 5 — dining areas, tables (floor plan), QR codes. */

export const TABLE_SHAPES = ['square', 'round', 'rectangle'] as const;

export const diningAreaSchema = z.object({
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().default(true),
});

/** Floor plan is a 24 × 16 grid; a table occupies width × height cells. */
export const FLOOR_COLUMNS = 24;
export const FLOOR_ROWS = 16;

const geometry = {
  posX: z
    .number()
    .int()
    .min(0)
    .max(FLOOR_COLUMNS - 1),
  posY: z
    .number()
    .int()
    .min(0)
    .max(FLOOR_ROWS - 1),
  width: z.number().int().min(1).max(6),
  height: z.number().int().min(1).max(6),
};

export const tableSchema = z
  .object({
    number: z.number().int().min(1).max(9999),
    name: z
      .string()
      .trim()
      .max(80)
      .nullish()
      .transform((v) => v || null),
    capacity: z.number().int().min(1).max(50),
    areaId: idSchema.nullable(),
    shape: z.enum(TABLE_SHAPES).default('square'),
    isActive: z.boolean().default(true),
    ...geometry,
  })
  .refine((t) => t.posX + t.width <= FLOOR_COLUMNS && t.posY + t.height <= FLOOR_ROWS, {
    message: 'Masa plan alanının dışına taşıyor',
    path: ['posX'],
  });

/** Saves the positions of several tables at once (floor plan editor). */
export const tableLayoutSchema = z.object({
  tables: z
    .array(
      z
        .object({ id: idSchema, ...geometry })
        .refine((t) => t.posX + t.width <= FLOOR_COLUMNS && t.posY + t.height <= FLOOR_ROWS, {
          message: 'Masa plan alanının dışına taşıyor',
        }),
    )
    .min(1)
    .max(500),
});

/** Public QR token: 22+ base64url characters (>= 128 bits). */
export const qrTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);
