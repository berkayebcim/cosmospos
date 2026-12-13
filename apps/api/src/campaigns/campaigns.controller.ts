import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { campaignSchema } from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { CampaignsService } from './campaigns.service.js';

@ApiTags('promotions')
@ApiBearerAuth()
@Controller()
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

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
}
