import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  supplierLedgerQuerySchema,
  supplierTransactionSchema,
  supplierTransactionVoidSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { SupplierLedgerService } from './supplier-ledger.service.js';

@ApiTags('inventory')
@ApiBearerAuth()
@RequireModule('module.stock')
@Controller()
export class SupplierLedgerController {
  constructor(private readonly ledgers: SupplierLedgerService) {}

  @Get('suppliers/balances')
  @RequirePermissions('report.financial')
  balances(@CurrentAuth() auth: AuthContext) {
    return this.ledgers.balances(auth);
  }

  @Get('suppliers/:id/ledger')
  @RequirePermissions('report.financial')
  ledger(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodPipe(supplierLedgerQuerySchema)) q: z.infer<typeof supplierLedgerQuerySchema>,
  ) {
    return this.ledgers.ledger(auth, id, q.includeVoided);
  }

  @Post('suppliers/:id/transactions')
  @RequirePermissions('expense.manage')
  @ApiZodBody(supplierTransactionSchema)
  record(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(supplierTransactionSchema)) body: z.infer<typeof supplierTransactionSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.ledgers.record(auth, id, body, meta);
  }

  @Post('supplier-transactions/:id/void')
  @HttpCode(200)
  @RequirePermissions('expense.manage')
  @ApiZodBody(supplierTransactionVoidSchema)
  void(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(supplierTransactionVoidSchema))
    body: z.infer<typeof supplierTransactionVoidSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.ledgers.void(auth, id, body.reason, meta);
  }
}
