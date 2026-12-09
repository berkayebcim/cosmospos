import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { orderActionSchema, orderListQuerySchema, staffOrderSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { OrdersService } from './orders.service.js';

@ApiTags('orders')
@ApiBearerAuth()
@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('branches/:branchId/orders')
  @RequirePermissions('order.view')
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(orderListQuerySchema)) q: z.infer<typeof orderListQuerySchema>,
  ) {
    return this.orders.list(auth, branchId, q);
  }

  @Post('branches/:branchId/orders')
  @RequirePermissions('order.create')
  @ApiZodBody(staffOrderSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(staffOrderSchema)) body: z.infer<typeof staffOrderSchema>,
  ) {
    return this.orders.placeStaffOrder(auth, branchId, body);
  }

  @Get('orders/:id')
  @RequirePermissions('order.view')
  detail(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.orders.detail(auth, id);
  }

  @Post('orders/:id/actions')
  @HttpCode(200)
  @ApiZodBody(orderActionSchema)
  act(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(orderActionSchema)) body: z.infer<typeof orderActionSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.orders.act(auth, id, body, meta);
  }
}
