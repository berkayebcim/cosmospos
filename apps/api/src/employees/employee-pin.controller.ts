import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { setPinSchema, verifyPinSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { EmployeePinService } from './employee-pin.service.js';

@ApiTags('employees')
@ApiBearerAuth()
@Controller('employees')
export class EmployeePinController {
  constructor(private readonly pins: EmployeePinService) {}

  @Put(':id/pin')
  @HttpCode(204)
  @RequirePermissions('employee.manage')
  @ApiZodBody(setPinSchema)
  setPin(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(setPinSchema)) body: z.infer<typeof setPinSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.pins.setPin(auth, id, body.pin, meta);
  }

  @Post('pin/verify')
  @HttpCode(200)
  @RateLimit({ name: 'pin', limit: 30, windowMs: 60_000, by: 'ip' })
  @ApiZodBody(verifyPinSchema)
  verify(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(verifyPinSchema)) body: z.infer<typeof verifyPinSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.pins.verifyPin(auth, body.employeeId, body.pin, meta);
  }
}
