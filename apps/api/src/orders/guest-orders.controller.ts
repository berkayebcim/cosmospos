import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { guestKeySchema, guestOrderSchema, qrTokenSchema } from '@cosmospos/validation';
import { Public } from '../auth/decorators.js';
import { ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { PublicMenuService } from '../tables/public-menu.service.js';
import { OrdersService } from './orders.service.js';

const MINUTE = 60_000;
const guestQuery = z.object({ guestKey: guestKeySchema });

/** Guest ordering behind a table QR code (no login). */
@ApiTags('public')
@Controller('public/qr/:token/orders')
export class GuestOrdersController {
  constructor(
    private readonly menu: PublicMenuService,
    private readonly orders: OrdersService,
  ) {}

  @Public()
  @Post()
  @RateLimit({ name: 'qr-order', limit: 10, windowMs: MINUTE, by: 'ip-token' })
  async place(
    @Param('token', new ZodPipe(qrTokenSchema)) token: string,
    @Body(new ZodPipe(guestOrderSchema)) body: z.infer<typeof guestOrderSchema>,
  ) {
    const qr = await this.menu.resolveForOrdering(token);
    return this.orders.placeGuestOrder(qr, body);
  }

  @Public()
  @Get()
  @RateLimit({ name: 'qr-order-status', limit: 120, windowMs: MINUTE, by: 'ip-token' })
  async mine(
    @Param('token', new ZodPipe(qrTokenSchema)) token: string,
    @Query(new ZodPipe(guestQuery)) q: z.infer<typeof guestQuery>,
  ) {
    const qr = await this.menu.resolve(token);
    return this.orders.guestOrders(qr, q.guestKey);
  }
}
