import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  guestKeySchema,
  guestPaymentSchema,
  PAYMENT_PROVIDERS,
  paymentAccountSaveSchema,
  paymentAccountStatusSchema,
  qrTokenSchema,
} from '@cosmospos/validation';
import type { AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, Public, RequireModule, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { PublicMenuService } from '../tables/public-menu.service.js';
import { PaymentAccountsService } from './payment-accounts.service.js';
import { PaymentsService } from './payments.service.js';

const MINUTE = 60_000;
const providerSchema = z.enum(PAYMENT_PROVIDERS);
/** iyzico keeps its own return route (registered first). */
const returnProviderSchema = z.enum(['sipay', 'garanti']);
type ReturnProvider = z.infer<typeof returnProviderSchema>;
const guestQuery = z.object({ guestKey: guestKeySchema });
const asObject = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;

@ApiTags('payments')
@ApiBearerAuth()
@RequireModule('module.pos')
@Controller('payment-accounts')
export class PaymentAccountsController {
  constructor(private readonly accounts: PaymentAccountsService) {}

  @Get()
  @RequirePermissions('tenant.settings.manage')
  settings(@CurrentAuth() auth: AuthContext) {
    return this.accounts.settings(auth);
  }

  @Put()
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(paymentAccountSaveSchema)
  save(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodPipe(paymentAccountSaveSchema)) body: z.infer<typeof paymentAccountSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.accounts.save(auth, body, meta);
  }

  @Post(':provider/test')
  @HttpCode(200)
  @RequirePermissions('tenant.settings.manage')
  @RateLimit({ name: 'payment-test', limit: 10, windowMs: MINUTE, by: 'ip' })
  test(
    @CurrentAuth() auth: AuthContext,
    @Param('provider', new ZodPipe(providerSchema)) provider: z.infer<typeof providerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.accounts.test(auth, provider, meta);
  }

  @Post(':provider/status')
  @HttpCode(200)
  @RequirePermissions('tenant.settings.manage')
  @ApiZodBody(paymentAccountStatusSchema)
  status(
    @CurrentAuth() auth: AuthContext,
    @Param('provider', new ZodPipe(providerSchema)) provider: z.infer<typeof providerSchema>,
    @Body(new ZodPipe(paymentAccountStatusSchema))
    body: z.infer<typeof paymentAccountStatusSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.accounts.setStatus(auth, provider, body.status, meta);
  }
}

/** Guests at a table paying by card (QR token + the device's own guest key). */
@ApiTags('public')
@Controller('public/qr/:token/payments')
export class GuestPaymentsController {
  constructor(
    private readonly menu: PublicMenuService,
    private readonly payments: PaymentsService,
  ) {}

  @Public()
  @Get()
  @RateLimit({ name: 'qr-pay-options', limit: 60, windowMs: MINUTE, by: 'ip-token' })
  async options(
    @Param('token', new ZodPipe(qrTokenSchema)) token: string,
    @Query(new ZodPipe(guestQuery)) q: z.infer<typeof guestQuery>,
  ) {
    return this.payments.guestOptions(await this.menu.resolve(token), q.guestKey);
  }

  @Public()
  @Post()
  @RateLimit({ name: 'qr-pay', limit: 6, windowMs: MINUTE, by: 'ip-token' })
  async start(
    @Param('token', new ZodPipe(qrTokenSchema)) token: string,
    @Body(new ZodPipe(guestPaymentSchema)) body: z.infer<typeof guestPaymentSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.payments.guestStart(await this.menu.resolve(token), body, meta);
  }
}

/** Result page data and provider callbacks. */
@ApiTags('public')
@Controller('public/payments')
export class PaymentCallbacksController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Get(':id')
  @RateLimit({ name: 'pay-status', limit: 120, windowMs: MINUTE, by: 'ip' })
  @Header('Cache-Control', 'no-store')
  status(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.status(id);
  }

  /** The guest's browser, posted here by iyzico. 303 turns it into a plain page load. */
  @Public()
  @Post('iyzico/return/:id')
  @RateLimit({ name: 'pay-return', limit: 60, windowMs: MINUTE, by: 'ip' })
  async iyzicoReturn(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    res.redirect(303, await this.payments.iyzicoReturn(id));
  }

  /**
   * Banks and institutions that post the guest's browser back (Garanti, Sipay). Also GET,
   * for a provider configured to return by link.
   */
  @Public()
  @Post(':provider/return/:id')
  @RateLimit({ name: 'pay-return', limit: 60, windowMs: MINUTE, by: 'ip' })
  async providerReturnPost(
    @Param('provider', new ZodPipe(returnProviderSchema)) provider: ReturnProvider,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    res.redirect(303, await this.payments.providerReturn(provider, id, asObject(body)));
  }

  @Public()
  @Get(':provider/return/:id')
  @RateLimit({ name: 'pay-return', limit: 60, windowMs: MINUTE, by: 'ip' })
  async providerReturnGet(
    @Param('provider', new ZodPipe(returnProviderSchema)) provider: ReturnProvider,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    res.redirect(303, await this.payments.providerReturn(provider, id, {}));
  }

  @Public()
  @Post('iyzico/webhook')
  @HttpCode(200)
  @RateLimit({ name: 'pay-webhook', limit: 300, windowMs: MINUTE, by: 'ip' })
  async iyzicoWebhook(
    @Body() body: unknown,
    @Headers('x-iyz-signature-v3') signature: string | undefined,
  ) {
    await this.payments.iyzicoWebhook(asObject(body), signature);
    return { received: true };
  }

  /** PayTR repeats its notification until it reads exactly "OK". */
  @Public()
  @Post('paytr/callback')
  @HttpCode(200)
  @Header('Content-Type', 'text/plain')
  @RateLimit({ name: 'pay-webhook', limit: 300, windowMs: MINUTE, by: 'ip' })
  async paytrCallback(@Body() body: unknown) {
    if (!(await this.payments.paytrCallback(asObject(body)))) {
      throw new BadRequestException('Doğrulama başarısız.');
    }
    return 'OK';
  }
}
