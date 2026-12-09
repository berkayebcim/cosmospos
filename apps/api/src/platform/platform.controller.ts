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
  platformAuditQuerySchema,
  platformTenantCreateSchema,
  platformTenantQuerySchema,
  platformTenantUpdateSchema,
  supportAccessRequestSchema,
  suspendTenantSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { SupportAccessService } from '../support/support-access.service.js';
import { PlatformService } from './platform.service.js';
import { SupportOverviewService } from './support-overview.service.js';

@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly support: SupportAccessService,
    private readonly overview: SupportOverviewService,
  ) {}

  @Get('metrics')
  @RequirePermissions('platform.metrics.view')
  metrics() {
    return this.platform.metrics();
  }

  @Get('plans')
  @RequirePermissions('platform.tenants.manage')
  plans() {
    return this.platform.plans();
  }

  @Get('tenants')
  @RequirePermissions('platform.tenants.manage')
  @ApiZodQuery(platformTenantQuerySchema)
  tenants(
    @Query(new ZodPipe(platformTenantQuerySchema)) q: z.infer<typeof platformTenantQuerySchema>,
  ) {
    return this.platform.listTenants(q);
  }

  @Get('tenants/:id')
  @RequirePermissions('platform.tenants.manage')
  tenant(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.platform.getTenant(id);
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

  @Patch('tenants/:id')
  @RequirePermissions('platform.tenants.manage')
  @ApiZodBody(platformTenantUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(platformTenantUpdateSchema)) body: z.infer<typeof platformTenantUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.platform.updateTenant(auth, id, body, meta);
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

  @Post('tenants/:id/owners/:userId/invitation-link')
  @HttpCode(200)
  @RequirePermissions('platform.tenants.manage')
  reissueInvitation(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.platform.reissueOwnerInvitation(auth, id, userId, meta);
  }

  @Get('audit-logs')
  @RequirePermissions('platform.tenants.manage')
  @ApiZodQuery(platformAuditQuerySchema)
  auditLogs(
    @Query(new ZodPipe(platformAuditQuerySchema)) q: z.infer<typeof platformAuditQuerySchema>,
  ) {
    return this.platform.auditLogs(q);
  }

  // --- OI-27 controlled support access --------------------------------------

  @Get('support-access')
  @RequirePermissions('platform.support_access')
  supportList() {
    return this.support.listForPlatform();
  }

  @Post('tenants/:id/support-access')
  @RequirePermissions('platform.support_access')
  @ApiZodBody(supportAccessRequestSchema)
  supportRequest(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(supportAccessRequestSchema)) body: z.infer<typeof supportAccessRequestSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.support.request(auth, id, body, meta);
  }

  @Post('support-access/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('platform.support_access')
  supportCancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.support.cancel(auth, id, meta);
  }

  /** Read-only view of a tenant's setup; only under an active, approved grant. */
  @Get('tenants/:id/support/overview')
  @RequirePermissions('platform.support_access')
  supportOverview(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.support.withGrant(auth, id, 'overview', meta, (tx) => this.overview.load(tx, id));
  }
}
