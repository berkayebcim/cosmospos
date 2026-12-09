import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  callActionSchema,
  deliveryActionSchema,
  guestCallSchema,
  qrTokenSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { PublicMenuService } from '../tables/public-menu.service.js';
import { ServiceService } from './service.service.js';

const MINUTE = 60_000;

@ApiTags('service')
@ApiBearerAuth()
@RequireModule('module.waiter')
@Controller()
export class ServiceController {
  constructor(private readonly service: ServiceService) {}

  @Get('branches/:branchId/service')
  @RequirePermissions('service.view')
  board(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
  ) {
    return this.service.board(auth, branchId);
  }

  @Get('branches/:branchId/order-menu')
  @RequirePermissions('order.create')
  menu(@CurrentAuth() auth: AuthContext, @Param('branchId', new ParseUUIDPipe()) branchId: string) {
    return this.service.menu(auth, branchId);
  }

  @Post('service/deliveries/actions')
  @HttpCode(200)
  @RequirePermissions('service.process')
  @ApiZodBody(deliveryActionSchema)
  deliveries(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(deliveryActionSchema)) body: z.infer<typeof deliveryActionSchema>,
  ) {
    return this.service.deliveries(auth, body.action, body.ids);
  }

  @Post('service/calls/:id/actions')
  @HttpCode(200)
  @RequirePermissions('service.process')
  @ApiZodBody(callActionSchema)
  call(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(callActionSchema)) body: z.infer<typeof callActionSchema>,
  ) {
    return this.service.callAction(auth, id, body.action);
  }
}

/** Guest "call waiter" / "ask for the bill" behind a table QR code. */
@ApiTags('public')
@Controller('public/qr/:token/calls')
export class GuestCallsController {
  constructor(
    private readonly menu: PublicMenuService,
    private readonly service: ServiceService,
  ) {}

  @Public()
  @Post()
  @RateLimit({ name: 'qr-call', limit: 6, windowMs: MINUTE, by: 'ip-token' })
  async create(
    @Param('token', new ZodPipe(qrTokenSchema)) token: string,
    @Body(new ZodPipe(guestCallSchema)) body: z.infer<typeof guestCallSchema>,
  ) {
    const qr = await this.menu.resolve(token);
    return this.service.guestCall(qr, body.reason, body.note);
  }

  @Public()
  @Get()
  @RateLimit({ name: 'qr-call-status', limit: 60, windowMs: MINUTE, by: 'ip-token' })
  async list(@Param('token', new ZodPipe(qrTokenSchema)) token: string) {
    return this.service.guestCalls(await this.menu.resolve(token));
  }
}
