import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  invoiceCreateSchema,
  invoicePaidSchema,
  invoiceVoidSchema,
  planChangeRequestSchema,
  planDecisionSchema,
  planUpdateSchema,
  platformSubscriptionQuerySchema,
  platformSubscriptionUpdateSchema,
  subscriptionCancelSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { SubscriptionsService } from './subscriptions.service.js';

/** The restaurant's own subscription. */
@ApiTags('subscription')
@ApiBearerAuth()
@Controller('subscription')
export class SubscriptionController {
  constructor(private readonly subs: SubscriptionsService) {}

  @Get()
  @RequirePermissions('subscription.view')
  overview(@CurrentAuth() auth: AuthContext) {
    return this.subs.overview(auth);
  }

  @Post('change-requests')
  @RequirePermissions('subscription.manage')
  @ApiZodBody(planChangeRequestSchema)
  request(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(planChangeRequestSchema)) body: z.infer<typeof planChangeRequestSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.requestChange(auth, body, meta);
  }

  @Post('change-requests/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('subscription.manage')
  cancelRequest(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.cancelRequest(auth, id, meta);
  }

  @Post('renewal')
  @HttpCode(200)
  @RequirePermissions('subscription.manage')
  @ApiZodBody(subscriptionCancelSchema)
  renewal(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(subscriptionCancelSchema)) body: z.infer<typeof subscriptionCancelSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.setCancelAtPeriodEnd(auth, body.cancelAtPeriodEnd, meta);
  }
}

/** Galaxy's Code: subscriptions, plans and invoices of every restaurant. */
@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform')
export class PlatformBillingController {
  constructor(private readonly subs: SubscriptionsService) {}

  @Get('billing/summary')
  @RequirePermissions('platform.metrics.view')
  summary() {
    return this.subs.summary();
  }

  @Get('subscriptions')
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodQuery(platformSubscriptionQuerySchema)
  list(
    @Query(new ZodPipe(platformSubscriptionQuerySchema))
    q: z.infer<typeof platformSubscriptionQuerySchema>,
  ) {
    return this.subs.list(q);
  }

  @Get('tenants/:id/subscription')
  @RequirePermissions('platform.subscriptions.manage')
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.subs.detail(id);
  }

  @Patch('tenants/:id/subscription')
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodBody(platformSubscriptionUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(platformSubscriptionUpdateSchema))
    body: z.infer<typeof platformSubscriptionUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.update(auth, id, body, meta);
  }

  @Post('change-requests/:id/decision')
  @HttpCode(200)
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodBody(planDecisionSchema)
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(planDecisionSchema)) body: z.infer<typeof planDecisionSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.decide(auth, id, body.approve, body.note, meta);
  }

  @Get('plans/full')
  @RequirePermissions('platform.plans.manage')
  plans() {
    return this.subs.plans();
  }

  @Patch('plans/:id')
  @RequirePermissions('platform.plans.manage')
  @ApiZodBody(planUpdateSchema)
  updatePlan(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(planUpdateSchema)) body: z.infer<typeof planUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.updatePlan(auth, id, body, meta);
  }

  @Post('tenants/:id/invoices')
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodBody(invoiceCreateSchema)
  createInvoice(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(invoiceCreateSchema)) body: z.infer<typeof invoiceCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.createInvoice(auth, id, body, meta);
  }

  @Post('invoices/:id/paid')
  @HttpCode(200)
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodBody(invoicePaidSchema)
  markPaid(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(invoicePaidSchema)) body: z.infer<typeof invoicePaidSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.markPaid(auth, id, body, meta);
  }

  @Post('invoices/:id/void')
  @HttpCode(200)
  @RequirePermissions('platform.subscriptions.manage')
  @ApiZodBody(invoiceVoidSchema)
  voidInvoice(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(invoiceVoidSchema)) body: z.infer<typeof invoiceVoidSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.subs.voidInvoice(auth, id, body.reason, meta);
  }
}
