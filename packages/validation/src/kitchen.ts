import { z } from 'zod';
import { idSchema } from './common';

export const STATION_TYPE_VALUES = ['hot', 'cold', 'beverage', 'dessert', 'other'] as const;

export const kitchenStationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(STATION_TYPE_VALUES),
  warnAfterMinutes: z.number().int().min(1).max(240).default(15),
  soundEnabled: z.boolean().default(true),
  isActive: z.boolean().default(true),
});

export const kitchenBoardQuerySchema = z.object({
  stationId: idSchema.optional(),
});

/** Marks some (itemIds) or all items of a ticket ready. */
export const ticketReadySchema = z.object({
  itemIds: z.array(idSchema).max(100).optional(),
});
