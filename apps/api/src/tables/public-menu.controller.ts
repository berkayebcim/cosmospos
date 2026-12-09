import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { qrTokenSchema } from '@cosmospos/validation';
import { Public } from '../auth/decorators.js';
import { ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { PublicMenuService } from './public-menu.service.js';

const MINUTE = 60_000;

/** Guest endpoints behind a table QR code; no login, per-IP limits. */
@ApiTags('public')
@Controller('public/qr/:token')
export class PublicMenuController {
  constructor(private readonly menu: PublicMenuService) {}

  @Public()
  @Get('menu')
  @RateLimit({ name: 'qr-menu', limit: 60, windowMs: MINUTE, by: 'ip-token' })
  get(@Param('token', new ZodPipe(qrTokenSchema)) token: string) {
    return this.menu.menu(token);
  }
}
