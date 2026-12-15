import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  deliveryChannelCreateSchema,
  deliveryChannelUpdateSchema,
  deliveryMappingSaveSchema,
  fiscalDeviceSaveSchema,
  PAYMENT_PROVIDERS,
  paymentAccountSaveSchema,
  paymentAccountStatusSchema,
} from '@cosmospos/validation';
import { ALL_BRANCHES, type AuthContext } from '../auth/auth-context.js';
import { CurrentAuth, RequirePermissions } from '../auth/decorators.js';
import { ReqMeta, type RequestMeta } from '../common/request-meta.js';
import { ApiZodBody, ZodPipe } from '../common/zod.js';
import { DeliveryService } from '../delivery/delivery.service.js';
import { FiscalService } from '../fiscal/fiscal.service.js';
import { BranchMenuService } from '../menu/branch-menu.service.js';
import { ProductsService } from '../menu/products.service.js';
import { PaymentAccountsService } from '../payments/payment-accounts.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';

const MINUTE = 60_000;
const providerSchema = z.enum(PAYMENT_PROVIDERS);

/** What a platform administrator may do inside a restaurant: its integrations, nothing else. */
const INTEGRATION_PERMISSIONS: ReadonlySet<string> = new Set([
  'tenant.settings.manage',
  'delivery.manage',
  'order.view',
  // Read-only menu, for matching delivery platform items to products.
  'menu.view',
]);

/**
 * Builds the principal a platform administrator acts with when setting up a restaurant's
 * integrations: the administrator's own identity (audit trails name them) scoped to that
 * one restaurant and to integration permissions only.
 */
@Injectable()
export class PlatformActingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async actFor(auth: AuthContext, tenantId: string): Promise<AuthContext> {
    const tenant = await this.prisma.withSystem((tx) =>
      tx.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: { id: true } }),
    );
    if (!tenant) throw new NotFoundException('İşletme bulunamadı.');
    return {
      ...auth,
      tenantId,
      permissions: INTEGRATION_PERMISSIONS,
      branchPermissions: new Map([[ALL_BRANCHES, INTEGRATION_PERMISSIONS]]),
      branchScope: 'all',
    };
  }

  async overview(tenantId: string) {
    const branches = await this.prisma.withTenant(tenantId, (tx) =>
      tx.branch.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true },
      }),
    );
    const ent = await this.entitlements.get(tenantId);
    return { branches, modules: ent.modules, usable: ent.usable };
  }

  async assertModule(tenantId: string, key: 'module.integrations'): Promise<void> {
    await this.entitlements.assertModule(tenantId, key);
  }
}

/**
 * Integrations of one restaurant, set up from the platform panel. Mirrors the restaurant's
 * own endpoints under /platform/tenants/:tenantId so the same screens serve both.
 * Secrets stay write-only here too.
 */
@ApiTags('platform')
@ApiBearerAuth()
@RequirePermissions('platform.tenants.manage')
@Controller('platform/tenants/:tenantId')
export class PlatformIntegrationsController {
  constructor(
    private readonly acting: PlatformActingService,
    private readonly payments: PaymentAccountsService,
    private readonly fiscal: FiscalService,
    private readonly delivery: DeliveryService,
    private readonly branchMenu: BranchMenuService,
    private readonly products: ProductsService,
  ) {}

  @Get('integrations')
  async overview(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    await this.acting.actFor(auth, tenantId);
    return this.acting.overview(tenantId);
  }

  // --- Online payment (virtual POS) ------------------------------------------------------

  @Get('payment-accounts')
  async paymentSettings(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    return this.payments.settings(await this.acting.actFor(auth, tenantId));
  }

  @Put('payment-accounts')
  @ApiZodBody(paymentAccountSaveSchema)
  async paymentSave(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body(new ZodPipe(paymentAccountSaveSchema)) body: z.infer<typeof paymentAccountSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.payments.save(await this.acting.actFor(auth, tenantId), body, meta);
  }

  @Post('payment-accounts/:provider/test')
  @HttpCode(200)
  @RateLimit({ name: 'payment-test', limit: 10, windowMs: MINUTE, by: 'ip' })
  async paymentTest(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('provider', new ZodPipe(providerSchema)) provider: z.infer<typeof providerSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.payments.test(await this.acting.actFor(auth, tenantId), provider, meta);
  }

  @Post('payment-accounts/:provider/status')
  @HttpCode(200)
  @ApiZodBody(paymentAccountStatusSchema)
  async paymentStatus(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('provider', new ZodPipe(providerSchema)) provider: z.infer<typeof providerSchema>,
    @Body(new ZodPipe(paymentAccountStatusSchema))
    body: z.infer<typeof paymentAccountStatusSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.payments.setStatus(
      await this.acting.actFor(auth, tenantId),
      provider,
      body.status,
      meta,
    );
  }

  // --- Cash registers (ÖKC) --------------------------------------------------------------

  @Get('fiscal-devices')
  async fiscalSettings(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    return this.fiscal.settings(await this.acting.actFor(auth, tenantId));
  }

  @Post('fiscal-devices')
  @ApiZodBody(fiscalDeviceSaveSchema)
  async fiscalCreate(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body(new ZodPipe(fiscalDeviceSaveSchema)) body: z.infer<typeof fiscalDeviceSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.saveDevice(await this.acting.actFor(auth, tenantId), null, body, meta);
  }

  @Put('fiscal-devices/:id')
  @ApiZodBody(fiscalDeviceSaveSchema)
  async fiscalUpdate(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(fiscalDeviceSaveSchema)) body: z.infer<typeof fiscalDeviceSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.saveDevice(await this.acting.actFor(auth, tenantId), id, body, meta);
  }

  @Post('fiscal-devices/:id/bridge-token')
  @RateLimit({ name: 'fiscal-bridge-token', limit: 10, windowMs: MINUTE, by: 'ip' })
  async fiscalToken(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.issueBridgeToken(await this.acting.actFor(auth, tenantId), id, meta);
  }

  @Post('fiscal-devices/:id/bridge-revoke')
  @HttpCode(200)
  async fiscalRevoke(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.fiscal.revokeBridge(await this.acting.actFor(auth, tenantId), id, meta);
  }

  // --- Delivery platforms ----------------------------------------------------------------

  private async deliveryFor(auth: AuthContext, tenantId: string) {
    const acting = await this.acting.actFor(auth, tenantId);
    await this.acting.assertModule(tenantId, 'module.integrations');
    return acting;
  }

  @Get('delivery/channels')
  async channels(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    return this.delivery.channels(await this.deliveryFor(auth, tenantId));
  }

  @Post('delivery/channels')
  @ApiZodBody(deliveryChannelCreateSchema)
  async channelCreate(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body(new ZodPipe(deliveryChannelCreateSchema))
    body: z.infer<typeof deliveryChannelCreateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.createChannel(await this.deliveryFor(auth, tenantId), body, meta);
  }

  @Patch('delivery/channels/:id')
  @ApiZodBody(deliveryChannelUpdateSchema)
  async channelUpdate(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(deliveryChannelUpdateSchema))
    body: z.infer<typeof deliveryChannelUpdateSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.updateChannel(await this.deliveryFor(auth, tenantId), id, body, meta);
  }

  @Post('delivery/channels/:id/rotate-secret')
  @HttpCode(200)
  async channelRotate(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.rotateSecret(await this.deliveryFor(auth, tenantId), id, meta);
  }

  @Post('delivery/channels/:id/test')
  @HttpCode(200)
  @RateLimit({ name: 'delivery-test', limit: 10, windowMs: MINUTE, by: 'ip' })
  async channelTest(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.delivery.testChannel(await this.deliveryFor(auth, tenantId), id);
  }

  @Get('delivery/channels/:id/platform-menu')
  @RateLimit({ name: 'delivery-test', limit: 10, windowMs: MINUTE, by: 'ip' })
  async channelMenu(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.delivery.platformMenu(await this.deliveryFor(auth, tenantId), id);
  }

  @Get('delivery/channels/:id/mappings')
  async channelMappings(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.delivery.mappings(await this.deliveryFor(auth, tenantId), id);
  }

  @Get('branches/:branchId/menu')
  async menu(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
  ) {
    return this.branchMenu.get(await this.deliveryFor(auth, tenantId), branchId);
  }

  @Get('products/:id')
  async product(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.products.get(await this.deliveryFor(auth, tenantId), id);
  }

  @Put('delivery/channels/:id/mappings')
  @ApiZodBody(deliveryMappingSaveSchema)
  async channelSaveMappings(
    @CurrentAuth() auth: AuthContext,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(deliveryMappingSaveSchema)) body: z.infer<typeof deliveryMappingSaveSchema>,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.delivery.saveMappings(await this.deliveryFor(auth, tenantId), id, body, meta);
  }
}
