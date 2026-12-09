import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  expenseCreateSchema,
  expenseListQuerySchema,
  expenseVoidSchema,
  reportQuerySchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth()
@RequireModule('module.reports')
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports/financial')
  @RequirePermissions('report.financial')
  financial(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(reportQuerySchema)) q: z.infer<typeof reportQuerySchema>,
  ) {
    return this.reports.report(auth, q);
  }

  @Get('expenses')
  @RequirePermissions('report.financial')
  expenses(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(expenseListQuerySchema)) q: z.infer<typeof expenseListQuerySchema>,
  ) {
    return this.reports.expenses(auth, q);
  }

  @Post('expenses')
  @RequirePermissions('expense.manage')
  @ApiZodBody(expenseCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(expenseCreateSchema)) body: z.infer<typeof expenseCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reports.createExpense(auth, body, meta);
  }

  @Post('expenses/:id/void')
  @HttpCode(200)
  @RequirePermissions('expense.manage')
  @ApiZodBody(expenseVoidSchema)
  void(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(expenseVoidSchema)) body: z.infer<typeof expenseVoidSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.reports.voidExpense(auth, id, body.reason, meta);
  }
}
