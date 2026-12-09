import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { supportAccessDecisionSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { SupportAccessService } from './support-access.service.js';

@ApiTags('support-access')
@ApiBearerAuth()
@Controller('tenant/support-access')
export class TenantSupportAccessController {
  constructor(private readonly support: SupportAccessService) {}

  @Get()
  @RequirePermissions('tenant.settings.manage')
  list(@CurrentAuth() auth: AuthContext) {
    return this.support.listForTenant(auth);
  }

  @Post(':id/decision')
  @HttpCode(200)
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(supportAccessDecisionSchema)
  decide(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(supportAccessDecisionSchema))
    body: z.infer<typeof supportAccessDecisionSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.support.decide(auth, id, body, meta);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @RequirePermissions('tenant.settings.manage')
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.support.revoke(auth, id, meta);
  }
}
