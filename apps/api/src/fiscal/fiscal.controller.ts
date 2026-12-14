import {
  Body,
  type CanActivate,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import {
  fiscalBridgeHeartbeatSchema,
  fiscalBridgeResultSchema,
  fiscalDeviceSaveSchema,
  fiscalReceiptCreateSchema,
  fiscalReceiptResolveSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { FiscalService, type BridgeDevice } from './fiscal.service.js';

type BridgeRequest = Request & { fiscalDevice?: BridgeDevice };

/** Checks the bridge token before anything else (body validation included). */
@Injectable()
class FiscalBridgeGuard implements CanActivate {
  constructor(private readonly fiscal: FiscalService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<BridgeRequest>();
    req.fiscalDevice = await this.fiscal.authenticateBridge(req.headers.authorization);
    return true;
  }
}

const Bridge = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<BridgeRequest>().fiscalDevice!,
);

const MINUTE = 60_000;

/** The restaurant's cash registers (ÖKC) and printing checks on them. */
@ApiTags('fiscal')
@ApiBearerAuth()
@RequireModule('module.pos')
@Controller()
export class FiscalController {
  constructor(private readonly fiscal: FiscalService) {}

  @Get('fiscal-devices')
  @RequirePermissions('tenant.settings.manage')
  settings(@CurrentAuth() auth: AuthContext) {
    return this.fiscal.settings(auth);
  }

  @Post('fiscal-devices')
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(fiscalDeviceSaveSchema)
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(fiscalDeviceSaveSchema)) body: z.infer<typeof fiscalDeviceSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.saveDevice(auth, null, body, meta);
  }

  @Put('fiscal-devices/:id')
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(fiscalDeviceSaveSchema)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(fiscalDeviceSaveSchema)) body: z.infer<typeof fiscalDeviceSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.saveDevice(auth, id, body, meta);
  }

  @Post('fiscal-devices/:id/bridge-token')
  @RequirePermissions('tenant.settings.manage')
  @RateLimit({ name: 'fiscal-bridge-token', limit: 10, windowMs: MINUTE, by: 'ip' })
  issueToken(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.issueBridgeToken(auth, id, meta);
  }

  @Post('fiscal-devices/:id/bridge-revoke')
  @HttpCode(200)
  @RequirePermissions('tenant.settings.manage')
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.revokeBridge(auth, id, meta);
  }

  @Get('checks/:id/fiscal')
  @RequirePermissions('check.view')
  forCheck(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.fiscal.forCheck(auth, id);
  }

  @Post('checks/:id/fiscal')
  @RequirePermissions('payment.collect')
  @ApiZodBody(fiscalReceiptCreateSchema)
  send(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(fiscalReceiptCreateSchema)) body: z.infer<typeof fiscalReceiptCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.send(auth, id, body.deviceId, meta);
  }

  @Post('fiscal-receipts/:id/resolve')
  @HttpCode(200)
  @RequirePermissions('payment.refund')
  @ApiZodBody(fiscalReceiptResolveSchema)
  resolve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(fiscalReceiptResolveSchema)) body: z.infer<typeof fiscalReceiptResolveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.resolve(auth, id, body, meta);
  }
}

/**
 * Bridge protocol: a local agent next to the register (cable / LAN, GMP3) or a maker's
 * cloud (TSM) authenticates with the device's bridge token and prints queued receipts.
 */
@ApiTags('fiscal-bridge')
@UseGuards(FiscalBridgeGuard)
@Controller('fiscal-bridge')
export class FiscalBridgeController {
  constructor(private readonly fiscal: FiscalService) {}

  @Public()
  @Post('heartbeat')
  @HttpCode(200)
  @RateLimit({ name: 'fiscal-bridge', limit: 300, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(fiscalBridgeHeartbeatSchema)
  heartbeat(
    @Bridge() device: BridgeDevice,
    @Body(new ZodPipe(fiscalBridgeHeartbeatSchema))
    body: z.infer<typeof fiscalBridgeHeartbeatSchema>,
  ) {
    return this.fiscal.heartbeat(device, body.version);
  }

  @Public()
  @Post('jobs/claim')
  @RateLimit({ name: 'fiscal-bridge', limit: 300, windowMs: MINUTE, by: 'ip' })
  async claim(@Bridge() device: BridgeDevice, @Res({ passthrough: true }) res: Response) {
    const job = await this.fiscal.claim(device);
    if (!job) {
      res.status(204);
      return;
    }
    res.status(200);
    return job;
  }

  @Public()
  @Post('jobs/:id/result')
  @HttpCode(200)
  @RateLimit({ name: 'fiscal-bridge', limit: 300, windowMs: MINUTE, by: 'ip' })
  @ApiZodBody(fiscalBridgeResultSchema)
  result(
    @Bridge() device: BridgeDevice,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(fiscalBridgeResultSchema)) body: z.infer<typeof fiscalBridgeResultSchema>,
  ) {
    return this.fiscal.result(device, id, body);
  }
}
