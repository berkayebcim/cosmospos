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
  shiftCancelSchema,
  shiftCreateSchema,
  shiftQuerySchema,
  shiftUpdateSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { ShiftsService } from './shifts.service.js';

@ApiTags('shifts')
@ApiBearerAuth()
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get()
  @RequirePermissions('shift.view')
  @ApiZodQuery(shiftQuerySchema)
  list(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(shiftQuerySchema)) q: z.infer<typeof shiftQuerySchema>,
  ) {
    return this.shifts.list(auth, q);
  }

  @Post()
  @RequirePermissions('shift.manage')
  @ApiZodBody(shiftCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(shiftCreateSchema)) body: z.infer<typeof shiftCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.shifts.create(auth, body, meta);
  }

  @Patch(':id')
  @RequirePermissions('shift.manage')
  @ApiZodBody(shiftUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(shiftUpdateSchema)) body: z.infer<typeof shiftUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.shifts.update(auth, id, body, meta);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('shift.manage')
  @ApiZodBody(shiftCancelSchema)
  cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(shiftCancelSchema)) body: z.infer<typeof shiftCancelSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.shifts.cancel(auth, id, body, meta);
  }

  @Post(':id/clock-in')
  @HttpCode(200)
  @RequirePermissions('shift.manage')
  clockIn(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.shifts.clockIn(auth, id, meta);
  }

  @Post(':id/clock-out')
  @HttpCode(200)
  @RequirePermissions('shift.manage')
  clockOut(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.shifts.clockOut(auth, id, meta);
  }
}
