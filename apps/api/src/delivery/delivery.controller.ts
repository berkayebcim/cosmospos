import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  deliveryChannelCreateSchema,
  deliveryChannelUpdateSchema,
  deliveryManualOrderSchema,
  deliveryMappingSaveSchema,
  deliveryRejectSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { DeliveryService } from './delivery.service.js';

const boardQuery = z.object({ branchId: z.uuid().optional() });

@ApiTags('delivery')
@ApiBearerAuth()
@RequireModule('module.integrations')
@Controller('delivery')
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get('board')
  @RequirePermissions('order.view')
  board(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(boardQuery)) q: z.infer<typeof boardQuery>,
  ) {
    return this.delivery.board(auth, q.branchId);
  }

  @Get('channels')
  @RequirePermissions('order.view')
  channels(@CurrentAuth() auth: AuthContext) {
    return this.delivery.channels(auth);
  }

  @Post('channels')
  @RequirePermissions('delivery.manage')
  @ApiZodBody(deliveryChannelCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(deliveryChannelCreateSchema))
    body: z.infer<typeof deliveryChannelCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.createChannel(auth, body, meta);
  }

  @Patch('channels/:id')
  @RequirePermissions('delivery.manage')
  @ApiZodBody(deliveryChannelUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(deliveryChannelUpdateSchema))
    body: z.infer<typeof deliveryChannelUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.updateChannel(auth, id, body, meta);
  }

  @Post('channels/:id/rotate-secret')
  @HttpCode(200)
  @RequirePermissions('delivery.manage')
  rotate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.rotateSecret(auth, id, meta);
  }

  @Post('channels/:id/test')
  @HttpCode(200)
  @RequirePermissions('delivery.manage')
  @RateLimit({ name: 'delivery-test', limit: 10, windowMs: 60_000, by: 'ip' })
  test(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.testChannel(auth, id);
  }

  @Get('channels/:id/platform-menu')
  @RequirePermissions('delivery.manage')
  @RateLimit({ name: 'delivery-test', limit: 10, windowMs: 60_000, by: 'ip' })
  platformMenu(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.platformMenu(auth, id);
  }

  @Get('channels/:id/mappings')
  @RequirePermissions('order.view')
  mappings(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.mappings(auth, id);
  }

  @Put('channels/:id/mappings')
  @RequirePermissions('delivery.manage')
  @ApiZodBody(deliveryMappingSaveSchema)
  saveMappings(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(deliveryMappingSaveSchema)) body: z.infer<typeof deliveryMappingSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.saveMappings(auth, id, body, meta);
  }

  @Post('channels/:id/orders')
  @RequirePermissions('order.create')
  @ApiZodBody(deliveryManualOrderSchema)
  manual(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(deliveryManualOrderSchema)) body: z.infer<typeof deliveryManualOrderSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.manualOrder(auth, id, body, meta);
  }

  @Post('orders/:id/accept')
  @HttpCode(200)
  accept(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.accept(auth, id);
  }

  @Get('orders/:id/reject-options')
  rejectOptions(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.rejectOptions(auth, id);
  }

  @Post('orders/:id/delivered')
  @HttpCode(200)
  delivered(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.delivery.delivered(auth, id);
  }

  @Post('orders/:id/reject')
  @HttpCode(200)
  @ApiZodBody(deliveryRejectSchema)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(deliveryRejectSchema)) body: z.infer<typeof deliveryRejectSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.reject(auth, id, body, meta);
  }

  @Post('orders/:id/handoff')
  @HttpCode(200)
  handoff(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.handoff(auth, id, meta);
  }
}

/** Signed order intake from a platform integrator (HMAC, see DeliveryService.webhook). */
@ApiTags('public')
@Controller('webhooks/delivery')
export class DeliveryWebhookController {
  constructor(private readonly delivery: DeliveryService) {}

  @Public()
  @Post(':channelId')
  @HttpCode(200)
  @RateLimit({ name: 'delivery-webhook', limit: 120, windowMs: 60_000, by: 'ip' })
  receive(
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-cosmospos-timestamp') timestamp?: string,
    @Headers('x-cosmospos-signature') signature?: string,
  ) {
    return this.delivery.webhook(channelId, req.rawBody, { timestamp, signature });
  }
}
