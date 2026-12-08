import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { platformTenantCreateSchema, suspendTenantSchema } from '@orbitora/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { PlatformService } from './platform.service.js';

@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('plans')
  @RequirePermissions('platform.tenants.manage')
  plans() {
    return this.platform.plans();
  }

  @Get('tenants')
  @RequirePermissions('platform.tenants.manage')
  tenants() {
    return this.platform.listTenants();
  }

  @Post('tenants')
  @RequirePermissions('platform.tenants.manage')
  @ApiZodBody(platformTenantCreateSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(platformTenantCreateSchema)) body: z.infer<typeof platformTenantCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.platform.createTenant(auth, body, meta);
  }

  @Post('tenants/:id/suspend')
  @HttpCode(200)
  @RequirePermissions('platform.tenants.manage')
  @ApiZodBody(suspendTenantSchema)
  suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(suspendTenantSchema)) body: z.infer<typeof suspendTenantSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.platform.setSuspended(auth, id, true, body.reason, meta);
  }

  @Post('tenants/:id/reactivate')
  @HttpCode(200)
  @RequirePermissions('platform.tenants.manage')
  reactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.platform.setSuspended(auth, id, false, null, meta);
  }
}
