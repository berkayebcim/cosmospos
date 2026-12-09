import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import {
  demoRequestQuerySchema,
  demoRequestSchema,
  demoRequestUpdateSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { MarketingService } from './marketing.service.js';

const HOUR = 3_600_000;

@ApiTags('public')
@Controller('public')
export class PublicMarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Public()
  @Get('plans')
  @RateLimit({ name: 'public-plans', limit: 120, windowMs: 60_000, by: 'ip' })
  plans() {
    return this.marketing.publicPlans();
  }

  @Public()
  @Post('demo-requests')
  @RateLimit({ name: 'demo-request', limit: 5, windowMs: HOUR, by: 'ip' })
  @ApiZodBody(demoRequestSchema)
  demo(
    @Body(new ZodPipe(demoRequestSchema)) body: z.infer<typeof demoRequestSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.marketing.createDemoRequest(body, meta);
  }
}

@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform/demo-requests')
export class PlatformDemoRequestsController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @RequirePermissions('platform.tenants.manage')
  @ApiZodQuery(demoRequestQuerySchema)
  list(@Query(new ZodPipe(demoRequestQuerySchema)) q: z.infer<typeof demoRequestQuerySchema>) {
    return this.marketing.list(q);
  }

  @Patch(':id')
  @RequirePermissions('platform.tenants.manage')
  @ApiZodBody(demoRequestUpdateSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(demoRequestUpdateSchema)) body: z.infer<typeof demoRequestUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.marketing.update(auth, id, body, meta);
  }
}
