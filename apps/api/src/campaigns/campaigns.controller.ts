import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { campaignSchema, displayScreenSchema, displayTokenSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { CampaignsService } from './campaigns.service.js';
import { DisplaysService } from './displays.service.js';

@ApiTags('promotions')
@ApiBearerAuth()
@Controller()
export class CampaignsController {
  constructor(
    private readonly campaigns: CampaignsService,
    private readonly displays: DisplaysService,
  ) {}

  @Get('campaigns')
  @RequirePermissions('menu.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.campaigns.list(auth);
  }

  @Post('campaigns')
  @RequirePermissions('product.edit')
  @ApiZodBody(campaignSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(campaignSchema)) body: z.infer<typeof campaignSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.campaigns.save(auth, null, body, meta);
  }

  @Put('campaigns/:id')
  @RequirePermissions('product.edit')
  @ApiZodBody(campaignSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(campaignSchema)) body: z.infer<typeof campaignSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.campaigns.save(auth, id, body, meta);
  }

  @Get('branches/:branchId/displays')
  @RequirePermissions('qr.manage')
  displaysList(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.displays.list(auth, branchId);
  }

  @Post('branches/:branchId/displays')
  @RequirePermissions('qr.manage')
  @ApiZodBody(displayScreenSchema)
  displayCreate(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body(new ZodPipe(displayScreenSchema)) body: z.infer<typeof displayScreenSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.displays.save(auth, branchId, null, body, meta);
  }

  @Patch('branches/:branchId/displays/:id')
  @RequirePermissions('qr.manage')
  @ApiZodBody(displayScreenSchema)
  displayUpdate(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(displayScreenSchema)) body: z.infer<typeof displayScreenSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.displays.save(auth, branchId, id, body, meta);
  }

  @Post('branches/:branchId/displays/:id/rotate')
  @HttpCode(200)
  @RequirePermissions('qr.manage')
  displayRotate(
    @CurrentAuth() auth: AuthContext,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.displays.rotate(auth, branchId, id, meta);
  }

  /** Public salon screen; the secret link is the credential. */
  @Public()
  @Get('public/displays/:token')
  @RateLimit({ name: 'display', limit: 60, windowMs: 60_000, by: 'ip-token' })
  publicDisplay(@Param('token', new ZodPipe(displayTokenSchema)) token: string) {
    return this.displays.publicView(token);
  }
}
