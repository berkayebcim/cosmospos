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
  kitchenBoardQuerySchema,
  kitchenStationSchema,
  ticketReadySchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { KitchenService } from './kitchen.service.js';

@ApiTags('kitchen')
@ApiBearerAuth()
@RequireModule('module.kitchen')
@Controller()
export class KitchenController {
  constructor(private readonly kitchen: KitchenService) {}

  @Get('branches/:branchId/kitchen')
  @RequirePermissions('kitchen.view')
  board(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Query(new ZodPipe(kitchenBoardQuerySchema)) q: z.infer<typeof kitchenBoardQuerySchema>,
  ) {
    return this.kitchen.board(auth, branchId, q.stationId);
  }

  @Post('kitchen/tickets/:id/start')
  @HttpCode(200)
  @RequirePermissions('kitchen.process')
  start(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.kitchen.start(auth, id);
  }

  @Post('kitchen/tickets/:id/ready')
  @HttpCode(200)
  @RequirePermissions('kitchen.process')
  @ApiZodBody(ticketReadySchema)
  ready(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(ticketReadySchema)) body: z.infer<typeof ticketReadySchema>,
  ) {
    return this.kitchen.ready(auth, id, body.itemIds);
  }

  @Get('branches/:branchId/stations')
  @RequirePermissions('kitchen.view')
  stations(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
  ) {
    return this.kitchen.stations(auth, branchId);
  }

  @Post('branches/:branchId/stations')
  @RequirePermissions('branch.manage')
  @ApiZodBody(kitchenStationSchema)
  createStation(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body(new ZodPipe(kitchenStationSchema)) body: z.infer<typeof kitchenStationSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.kitchen.saveStation(auth, branchId, null, body, meta);
  }

  @Patch('branches/:branchId/stations/:id')
  @RequirePermissions('branch.manage')
  @ApiZodBody(kitchenStationSchema)
  updateStation(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(kitchenStationSchema)) body: z.infer<typeof kitchenStationSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.kitchen.saveStation(auth, branchId, id, body, meta);
  }
}
