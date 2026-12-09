import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { tenantSettingsUpdateSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { TenantService } from './tenant.service.js';

@ApiTags('tenant')
@ApiBearerAuth()
@Controller('tenant')
export class TenantController {
  constructor(private readonly tenant: TenantService) {}

  /** Any signed-in tenant user may read the business profile (name, plan, usage). */
  @Get()
  get(@CurrentAuth() auth: AuthContext) {
    return this.tenant.get(auth);
  }

  @Patch()
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(tenantSettingsUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(tenantSettingsUpdateSchema)) body: z.infer<typeof tenantSettingsUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.tenant.update(auth, body, meta);
  }
}
