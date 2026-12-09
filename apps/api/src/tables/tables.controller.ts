import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { diningAreaSchema, idSchema, tableLayoutSchema, tableSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { TableTransferService } from './table-transfer.js';
import { TablesService } from './tables.service.js';

const transferBody = z.object({ targetTableId: idSchema });

const sheetQuery = z.object({
  /** Comma separated table ids; empty = all active tables. */
  tableIds: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : []))
    .pipe(z.array(idSchema).max(500)),
});

@ApiTags('tables')
@ApiBearerAuth()
@Controller('branches/:branchId')
export class TablesController {
  constructor(
    private readonly tables: TablesService,
    private readonly transfers: TableTransferService,
  ) {}

  /** Move the open bill to an empty table, or merge it into the target table's bill. */
  @Post('tables/:tableId/transfer')
  @HttpCode(200)
  @RequirePermissions('order.update')
  @ApiZodBody(transferBody)
  transfer(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('tableId', ParseUUIDPipe) tableId: string,
    @Body(new ZodPipe(transferBody)) body: z.infer<typeof transferBody>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.transfers.transfer(auth, branchId, tableId, body.targetTableId, meta);
  }

  @Get('floor-plan')
  @RequirePermissions('table.view')
  floorPlan(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
  ) {
    return this.tables.floorPlan(auth, branchId);
  }

  @Post('areas')
  @RequirePermissions('table.manage')
  @ApiZodBody(diningAreaSchema)
  createArea(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(diningAreaSchema)) body: z.infer<typeof diningAreaSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.createArea(auth, branchId, body, meta);
  }

  @Patch('areas/:areaId')
  @RequirePermissions('table.manage')
  @ApiZodBody(diningAreaSchema)
  updateArea(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('areaId', new ParseUUIDPipe()) areaId: string,
    @Body(new ZodPipe(diningAreaSchema)) body: z.infer<typeof diningAreaSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.updateArea(auth, branchId, areaId, body, meta);
  }

  @Delete('areas/:areaId')
  @HttpCode(204)
  @RequirePermissions('table.manage')
  deleteArea(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('areaId', new ParseUUIDPipe()) areaId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.deleteArea(auth, branchId, areaId, meta);
  }

  @Post('tables')
  @RequirePermissions('table.manage')
  @ApiZodBody(tableSchema)
  createTable(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(tableSchema)) body: z.infer<typeof tableSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.createTable(auth, branchId, body, meta);
  }

  @Put('tables/layout')
  @HttpCode(204)
  @RequirePermissions('table.manage')
  @ApiZodBody(tableLayoutSchema)
  saveLayout(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(tableLayoutSchema)) body: z.infer<typeof tableLayoutSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.saveLayout(auth, branchId, body, meta);
  }

  @Put('tables/:tableId')
  @RequirePermissions('table.manage')
  @ApiZodBody(tableSchema)
  updateTable(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @Body(new ZodPipe(tableSchema)) body: z.infer<typeof tableSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.updateTable(auth, branchId, tableId, body, meta);
  }

  @Delete('tables/:tableId')
  @RequirePermissions('table.manage')
  deleteTable(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.deleteTable(auth, branchId, tableId, meta);
  }

  @Post('tables/:tableId/qr/rotate')
  @RequirePermissions('qr.manage')
  rotateQr(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tables.rotateQr(auth, branchId, tableId, meta);
  }

  @Get('tables/:tableId/qr.png')
  @RequirePermissions('qr.manage')
  async qrImage(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('tableId', new ParseUUIDPipe()) tableId: string,
    @Res() res: Response,
  ) {
    const { png, filename } = await this.tables.qrImage(auth, branchId, tableId);
    res.set({
      'Content-Type': 'image/png',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    res.end(png);
  }

  @Get('qr-sheet.pdf')
  @RequirePermissions('qr.manage')
  async qrSheet(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(sheetQuery)) q: z.infer<typeof sheetQuery>,
    @Res() res: Response,
  ) {
    const pdf = await this.tables.qrSheet(auth, branchId, q.tableIds);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="masa-qr-kodlari.pdf"',
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  }
}
