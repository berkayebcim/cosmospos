import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  checkCustomerSchema,
  checkDiscountSchema,
  checkItemVoidSchema,
  checkListQuerySchema,
  dayCloseSchema,
  dayQuerySchema,
  paymentCreateSchema,
  paymentListQuerySchema,
  refundCreateSchema,
  refundResolveSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { PosService } from './pos.service.js';

@ApiTags('pos')
@ApiBearerAuth()
@RequireModule('module.pos')
@Controller()
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Get('branches/:branchId/checks')
  @RequirePermissions('check.view')
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(checkListQuerySchema)) q: z.infer<typeof checkListQuerySchema>,
  ) {
    return this.pos.list(auth, branchId, q);
  }

  @Get('checks/:id')
  @RequirePermissions('check.view')
  detail(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.pos.detail(auth, id);
  }

  @Post('checks/:id/customer')
  @HttpCode(200)
  @RequirePermissions('payment.collect')
  @ApiZodBody(checkCustomerSchema)
  setCustomer(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(checkCustomerSchema)) body: z.infer<typeof checkCustomerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.setCustomer(auth, id, body.customerId, meta);
  }

  @Post('checks/:id/discounts')
  @HttpCode(200)
  @RequirePermissions('check.discount')
  @ApiZodBody(checkDiscountSchema)
  discount(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(checkDiscountSchema)) body: z.infer<typeof checkDiscountSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.discount(auth, id, body, meta);
  }

  @Post('checks/:id/discounts/:adjustmentId/reverse')
  @HttpCode(200)
  @RequirePermissions('check.discount')
  reverse(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('adjustmentId', new ParseUUIDPipe()) adjustmentId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.reverseDiscount(auth, id, adjustmentId, meta);
  }

  @Post('checks/:id/items/:itemId/void')
  @HttpCode(200)
  @RequirePermissions('check.manage')
  @ApiZodBody(checkItemVoidSchema)
  voidItem(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body(new ZodPipe(checkItemVoidSchema)) body: z.infer<typeof checkItemVoidSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.voidItem(auth, id, itemId, body.reason, meta);
  }

  @Post('checks/:id/payments')
  @HttpCode(200)
  @RequirePermissions('payment.collect')
  @ApiZodBody(paymentCreateSchema)
  pay(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(paymentCreateSchema)) body: z.infer<typeof paymentCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.pay(auth, id, body, meta);
  }

  @Post('refunds/:id/resolve')
  @HttpCode(200)
  @RequirePermissions('payment.refund')
  @ApiZodBody(refundResolveSchema)
  resolveRefund(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(refundResolveSchema)) body: z.infer<typeof refundResolveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.resolveRefund(auth, id, body, meta);
  }

  @Post('payments/:id/refunds')
  @HttpCode(200)
  @RequirePermissions('payment.refund')
  @ApiZodBody(refundCreateSchema)
  refund(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(refundCreateSchema)) body: z.infer<typeof refundCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.refund(auth, id, body, meta);
  }

  @Get('branches/:branchId/payments')
  @RequirePermissions('payment.view')
  payments(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(paymentListQuerySchema)) q: z.infer<typeof paymentListQuerySchema>,
  ) {
    return this.pos.payments(auth, branchId, q.date, q.page, q.pageSize);
  }

  @Get('branches/:branchId/day')
  @RequirePermissions('payment.view')
  day(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(dayQuerySchema)) q: z.infer<typeof dayQuerySchema>,
  ) {
    return this.pos.day(auth, branchId, q.date);
  }

  @Post('branches/:branchId/day/close')
  @HttpCode(200)
  @RequirePermissions('day_end.close')
  @ApiZodBody(dayCloseSchema)
  closeDay(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(dayCloseSchema)) body: z.infer<typeof dayCloseSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pos.closeDay(auth, branchId, body, meta);
  }
}
