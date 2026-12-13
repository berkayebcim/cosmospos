import { z } from 'zod';
import { idSchema } from './common';
import { guestKeySchema } from './orders';

export const deliveryActionSchema = z.object({
  action: z.enum(['pickup', 'serve']),
  ids: z.array(idSchema).min(1).max(50),
});

export const callActionSchema = z.object({
  action: z.enum(['acknowledge', 'resolve']),
});

export const guestCallSchema = z.object({
  guestKey: guestKeySchema,
  reason: z.enum(['waiter', 'bill', 'pay_card', 'pay_cash', 'other']),
  note: z.string().trim().max(280).optional().nullable(),
});
