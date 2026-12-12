import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  DeliveryBoard,
  DeliveryBoardOrder,
  DeliveryChannelSecret,
  DeliveryChannelView,
  DeliveryInfo,
  DeliveryMappingRow,
  DeliveryProvider,
  DeliveryRejectOption,
  PlatformMenuItem,
} from '@cosmospos/types';
import type {
  deliveryChannelCreateSchema,
  deliveryChannelUpdateSchema,
  deliveryManualOrderSchema,
  deliveryMappingSaveSchema,
  deliveryRejectSchema,
  deliveryWebhookOrderSchema,
} from '@cosmospos/validation';
import { DELIVERY_CREDENTIAL_FIELDS, deliveryWebhookSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import {
  assertBranchAccess,
  assertCan,
  branchWhere,
  can,
  canAccessBranch,
  tenantOf,
  type AuthContext,
} from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { Prisma } from '../generated/prisma/client.js';
import { onCheckPaid } from '../inventory/stock-flow.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { syncOrderStatus } from '../orders/kitchen-flow.js';
import { OrdersService } from '../orders/orders.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EncryptionService } from '../security/encryption.service.js';
import {
  DELIVERY_ADAPTERS,
  PlatformError,
  type ChannelAccess,
  type PlatformOrder,
} from './adapters.js';
import { enqueueDelivery, platformRef } from './outbox.js';
import { obj, text } from './platform-http.js';
import { pluginTokenValid, yemeksepetiOrder } from './yemeksepeti.js';

/** Webhook signatures older than this are rejected (replay protection). */
const MAX_SKEW_SECONDS = 300;
const ACTIVE_STATUSES = [
  'placed',
  'pending_acceptance',
  'accepted',
  'preparing',
  'partially_ready',
  'ready',
  'picked_up',
] as const;

const CHANNEL_INCLUDE = {
  branch: { select: { id: true, name: true } },
  _count: { select: { mappings: true } },
} as const;
export const pluginPath = (channelId: string) => `/webhooks/yemeksepeti/${channelId}`;

/** A known platform takes exactly its own keys, all of them. */
function assertCredentials(provider: DeliveryProvider, given: Record<string, string>) {
  const fields = DELIVERY_CREDENTIAL_FIELDS[provider];
  if (!fields.length) return;
  const missing = fields.filter((f) => !given[f.key]);
  const unknown = Object.keys(given).filter((k) => !fields.some((f) => f.key === k));
  if (missing.length || unknown.length) {
    throw new BadRequestException({
      message: missing.length ? 'API bilgilerinin tamamını girin.' : 'Beklenmeyen API alanı.',
      details: missing.map((f) => ({ path: `credentials.${f.key}`, message: 'Zorunlu.' })),
    });
  }
}

type ChannelRow = Prisma.DeliveryChannelGetPayload<{ include: typeof CHANNEL_INCLUDE }>;

const BOARD_SELECT = {
  id: true,
  orderNumber: true,
  source: true,
  channelId: true,
  externalOrderId: true,
  status: true,
  totalMinor: true,
  externalTotalMinor: true,
  customerNote: true,
  deliveryInfo: true,
  createdAt: true,
  acceptedAt: true,
  readyAt: true,
  items: {
    where: { status: { notIn: ['cancelled', 'rejected'] } },
    select: { productName: true, variantName: true, quantity: true, status: true },
  },
  outbox: { select: { action: true, status: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderSelect;
type BoardRow = Prisma.OrderGetPayload<{ select: typeof BOARD_SELECT }>;

export const webhookPath = (channelId: string) => `/webhooks/delivery/${channelId}`;

/** Deterministic order idempotency key for a platform order (fits VarChar(80)). */
const orderKey = (channelId: string, externalOrderId: string) =>
  `dlv-${createHash('sha256').update(`${channelId}:${externalOrderId}`).digest('hex').slice(0, 48)}`;

/**
 * Online delivery platforms (Yemeksepeti, Getir Yemek, Trendyol Yemek, Migros Yemek):
 * per-branch channels, product mapping, signed order intake, acceptance, courier
 * hand-off and the outbox of status updates owed to each platform.
 */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
    private readonly crypto: EncryptionService,
    private readonly notifications: NotificationsService,
  ) {}

  private view(c: ChannelRow): DeliveryChannelView {
    return {
      id: c.id,
      branch: c.branch,
      provider: c.provider,
      externalStoreId: c.externalStoreId,
      status: c.status,
      autoAccept: c.autoAccept,
      commissionBps: c.commissionBps,
      hasCredentials: c.encryptedCredentials !== null,
      webhookPath: webhookPath(c.id),
      pluginPath: c.provider === 'yemeksepeti' ? pluginPath(c.id) : null,
      officialAdapter: !!DELIVERY_ADAPTERS[c.provider],
      prepMinutes: c.prepMinutes,
      mappedProducts: c._count.mappings,
      lastOrderAt: c.lastOrderAt?.toISOString() ?? null,
      lastError: c.lastError,
      lastErrorAt: c.lastErrorAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  }

  private secretAad = (channelId: string) => `delivery-webhook:${channelId}`;
  private credAad = (channelId: string) => `delivery-credentials:${channelId}`;

  /** Decrypted access to the platform (only for channels with stored keys). */
  access(c: {
    id: string;
    externalStoreId: string;
    encryptedCredentials: Uint8Array | null;
  }): ChannelAccess {
    if (!c.encryptedCredentials) throw new PlatformError('API bilgileri girilmemiş.', true);
    const plain = this.crypto.decrypt(c.encryptedCredentials, this.credAad(c.id));
    return {
      credentials: JSON.parse(plain) as Record<string, string>,
      externalStoreId: c.externalStoreId,
    };
  }

  private async channelFor(tx: Tx, auth: AuthContext, id: string, permission: string) {
    const c = await tx.deliveryChannel.findFirst({ where: { id }, include: CHANNEL_INCLUDE });
    if (!c || !canAccessBranch(auth, c.branchId)) throw new NotFoundException('Kanal bulunamadı.');
    assertCan(auth, permission, c.branchId);
    return c;
  }

  // --- channels --------------------------------------------------------------------------

  async channels(auth: AuthContext): Promise<DeliveryChannelView[]> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.deliveryChannel.findMany({
        where: { tenantId, ...branchWhere(auth, 'order.view') },
        include: CHANNEL_INCLUDE,
        orderBy: [{ branch: { name: 'asc' } }, { provider: 'asc' }],
      });
      return rows.map((r) => this.view(r));
    });
  }

  async createChannel(
    auth: AuthContext,
    input: z.infer<typeof deliveryChannelCreateSchema>,
    meta: RequestMeta,
  ): Promise<DeliveryChannelSecret> {
    assertBranchAccess(auth, input.branchId);
    assertCan(auth, 'delivery.manage', input.branchId);
    if (input.credentials) assertCredentials(input.provider, input.credentials);
    const tenantId = tenantOf(auth);
    const secret = `whsec_${randomBytes(32).toString('base64url')}`;
    const channel = await this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, tenantId, deletedAt: null },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const exists = await tx.deliveryChannel.findFirst({
        where: { branchId: input.branchId, provider: input.provider },
      });
      if (exists) throw new ConflictException('Bu şube için bu platform zaten bağlı.');
      const created = await tx.deliveryChannel.create({
        data: {
          tenantId,
          branchId: input.branchId,
          provider: input.provider,
          externalStoreId: input.externalStoreId,
          autoAccept: input.autoAccept,
          commissionBps: input.commissionBps,
          prepMinutes: input.prepMinutes,
          // Placeholder replaced below once the id (used as AAD) is known.
          encryptedWebhookSecret: new Uint8Array(1),
          createdById: auth.userId,
        },
        select: { id: true },
      });
      await tx.deliveryChannel.update({
        where: { id: created.id },
        data: {
          encryptedWebhookSecret: this.crypto.encrypt(secret, this.secretAad(created.id)),
          ...(input.credentials
            ? {
                encryptedCredentials: this.crypto.encrypt(
                  JSON.stringify(input.credentials),
                  this.credAad(created.id),
                ),
              }
            : {}),
        },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: input.branchId,
        actorUserId: auth.userId,
        action: 'delivery.channel_created',
        entityType: 'delivery_channel',
        entityId: created.id,
        after: {
          provider: input.provider,
          externalStoreId: input.externalStoreId,
          autoAccept: input.autoAccept,
          credentials: input.credentials ? Object.keys(input.credentials) : [],
        },
        meta,
      });
      return tx.deliveryChannel.findUniqueOrThrow({
        where: { id: created.id },
        include: CHANNEL_INCLUDE,
      });
    });
    return { channel: this.view(channel), webhookSecret: secret };
  }

  async updateChannel(
    auth: AuthContext,
    id: string,
    input: z.infer<typeof deliveryChannelUpdateSchema>,
    meta: RequestMeta,
  ): Promise<DeliveryChannelView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.channelFor(tx, auth, id, 'delivery.manage');
      if (input.credentials) assertCredentials(c.provider, input.credentials);
      const data: Prisma.DeliveryChannelUpdateInput = {};
      if (input.externalStoreId !== undefined) data.externalStoreId = input.externalStoreId;
      if (input.autoAccept !== undefined) data.autoAccept = input.autoAccept;
      if (input.commissionBps !== undefined) data.commissionBps = input.commissionBps;
      if (input.prepMinutes !== undefined) data.prepMinutes = input.prepMinutes;
      if (input.status) {
        data.status = input.status;
        if (input.status === 'active') {
          data.lastError = null;
          data.lastErrorAt = null;
        }
      }
      if (input.credentials !== undefined) {
        data.encryptedCredentials = input.credentials
          ? this.crypto.encrypt(JSON.stringify(input.credentials), this.credAad(id))
          : null;
      }
      await tx.deliveryChannel.update({ where: { id }, data });
      await this.audit.record(tx, {
        tenantId,
        branchId: c.branchId,
        actorUserId: auth.userId,
        action: 'delivery.channel_updated',
        entityType: 'delivery_channel',
        entityId: id,
        before: { status: c.status, autoAccept: c.autoAccept, externalStoreId: c.externalStoreId },
        after: {
          ...input,
          credentials:
            input.credentials === undefined
              ? undefined
              : input.credentials
                ? Object.keys(input.credentials)
                : null,
        } as Prisma.JsonObject,
        meta,
      });
      return this.view(
        await tx.deliveryChannel.findUniqueOrThrow({ where: { id }, include: CHANNEL_INCLUDE }),
      );
    });
  }

  async rotateSecret(
    auth: AuthContext,
    id: string,
    meta: RequestMeta,
  ): Promise<DeliveryChannelSecret> {
    const tenantId = tenantOf(auth);
    const secret = `whsec_${randomBytes(32).toString('base64url')}`;
    const channel = await this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.channelFor(tx, auth, id, 'delivery.manage');
      await tx.deliveryChannel.update({
        where: { id },
        data: { encryptedWebhookSecret: this.crypto.encrypt(secret, this.secretAad(id)) },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: c.branchId,
        actorUserId: auth.userId,
        action: 'delivery.secret_rotated',
        entityType: 'delivery_channel',
        entityId: id,
        meta,
      });
      return tx.deliveryChannel.findUniqueOrThrow({ where: { id }, include: CHANNEL_INCLUDE });
    });
    return { channel: this.view(channel), webhookSecret: secret };
  }

  // --- platform API ------------------------------------------------------------------------

  /** Checks the keys against the platform; a working channel opens for orders. */
  async testChannel(auth: AuthContext, id: string): Promise<{ ok: boolean; message: string }> {
    const tenantId = tenantOf(auth);
    const c = await this.prisma.withTenant(tenantId, (tx) =>
      this.channelFor(tx, auth, id, 'delivery.manage'),
    );
    const adapter = DELIVERY_ADAPTERS[c.provider];
    if (!adapter) throw new ConflictException('Bu platformun açık bir API’si yok.');
    if (!c.encryptedCredentials) throw new ConflictException('Önce API bilgilerini girin.');
    try {
      await adapter.test(this.access(c));
    } catch (err) {
      if (!(err instanceof PlatformError)) throw err;
      await this.channelError(tenantId, id, err.message);
      return { ok: false, message: err.message };
    }
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.deliveryChannel.update({
        where: { id },
        data: {
          lastError: null,
          lastErrorAt: null,
          ...(c.status === 'disabled' ? {} : { status: 'active' as const }),
        },
      }),
    );
    return { ok: true, message: `${PROVIDER_NAMES[c.provider]} bağlantısı çalışıyor.` };
  }

  async platformMenu(auth: AuthContext, id: string): Promise<PlatformMenuItem[]> {
    const c = await this.prisma.withTenant(tenantOf(auth), (tx) =>
      this.channelFor(tx, auth, id, 'delivery.manage'),
    );
    const adapter = DELIVERY_ADAPTERS[c.provider];
    if (!adapter?.menu) {
      throw new ConflictException('Bu platform menüsünü API ile vermiyor; kodları elle girin.');
    }
    if (!c.encryptedCredentials) throw new ConflictException('Önce API bilgilerini girin.');
    try {
      return await adapter.menu(this.access(c));
    } catch (err) {
      if (err instanceof PlatformError) throw new UnprocessableEntityException(err.message);
      throw err;
    }
  }

  async rejectOptions(auth: AuthContext, orderId: string): Promise<DeliveryRejectOption[]> {
    const o = await this.prisma.withTenant(tenantOf(auth), async (tx) => {
      const row = await tx.order.findFirst({
        where: { id: orderId, channelId: { not: null } },
        select: { branchId: true, externalOrderId: true, deliveryInfo: true, channel: true },
      });
      if (!row || !canAccessBranch(auth, row.branchId))
        throw new NotFoundException('Sipariş bulunamadı.');
      assertCan(auth, 'order.cancel', row.branchId);
      return row;
    });
    const adapter = DELIVERY_ADAPTERS[o.channel!.provider];
    if (!adapter || !platformRef(o.deliveryInfo) || !o.channel!.encryptedCredentials) return [];
    try {
      return await adapter.rejectOptions(this.access(o.channel!), o.externalOrderId!);
    } catch (err) {
      if (err instanceof PlatformError) throw new UnprocessableEntityException(err.message);
      throw err;
    }
  }

  /** Verifies a call of the Yemeksepeti middleware; the same 401 for every mistake. */
  private async yemeksepetiChannel(
    channelId: string,
    remoteId: string,
    authorization: string | undefined,
  ) {
    const c = await this.prisma.withSystem((tx) =>
      tx.deliveryChannel.findFirst({ where: { id: channelId, provider: 'yemeksepeti' } }),
    );
    const secret = c?.encryptedCredentials ? this.access(c).credentials.pluginSecret : undefined;
    if (
      !c ||
      !secret ||
      c.externalStoreId !== remoteId ||
      !pluginTokenValid(secret, authorization)
    ) {
      throw new UnauthorizedException('İmza doğrulanamadı.');
    }
    return c;
  }

  async yemeksepetiOrder(
    channelId: string,
    remoteId: string,
    authorization: string | undefined,
    body: unknown,
  ): Promise<string> {
    const c = await this.yemeksepetiChannel(channelId, remoteId, authorization);
    const refuse = (reason: string, message: string) => new HttpException({ reason, message }, 400);
    if (c.status !== 'active') throw refuse('CLOSED', 'Restoran sipariş almıyor.');
    const order = yemeksepetiOrder(obj(body));
    if (!order) throw refuse('TECHNICAL_PROBLEM', 'Unexpected order payload');
    try {
      return (await this.ingest(c.tenantId, c.id, order)).orderId;
    } catch (err) {
      if (!(err instanceof HttpException) || err.getStatus() >= 500) throw err;
      const unmapped = err instanceof UnprocessableEntityException;
      throw refuse(unmapped ? 'MENU_ACCOUNT_SETTINGS' : 'ITEM_UNAVAILABLE', err.message);
    }
  }

  async yemeksepetiStatus(
    channelId: string,
    remoteId: string,
    remoteOrderId: string,
    authorization: string | undefined,
    body: unknown,
  ): Promise<void> {
    const c = await this.yemeksepetiChannel(channelId, remoteId, authorization);
    const b = obj(body);
    if (text(b.status) !== 'ORDER_CANCELLED') return; // informational
    const order = /^[0-9a-f-]{36}$/.test(remoteOrderId)
      ? await this.prisma.withTenant(c.tenantId, (tx) =>
          tx.order.findFirst({
            where: { id: remoteOrderId, channelId: c.id },
            select: { externalOrderId: true },
          }),
        )
      : null;
    if (!order) throw new NotFoundException('Order not found');
    await this.platformCancel(
      c.tenantId,
      c.id,
      order.externalOrderId!,
      text(b.message).slice(0, 280) || null,
    );
  }

  /** The restaurant's own courier delivered an order of a connected platform. */
  async delivered(auth: AuthContext, orderId: string): Promise<DeliveryBoardOrder> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await this.lockChannelOrder(tx, auth, orderId, 'order.update');
      const row = await this.boardOrder(tx, orderId);
      if (!row.canMarkDelivered || o.status !== 'completed') {
        throw new ConflictException('Bu sipariş için teslim bildirimi gerekmiyor.');
      }
      await enqueueDelivery(tx, orderId, 'delivered');
      return this.boardOrder(tx, orderId);
    });
  }

  // --- product mapping -------------------------------------------------------------------

  async mappings(auth: AuthContext, channelId: string): Promise<DeliveryMappingRow[]> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.channelFor(tx, auth, channelId, 'order.view');
      const rows = await tx.deliveryProductMap.findMany({
        where: { channelId },
        orderBy: { externalCode: 'asc' },
        include: {
          product: {
            select: { id: true, name: true, variants: { select: { id: true, name: true } } },
          },
        },
      });
      return rows.map((r) => ({
        externalCode: r.externalCode,
        product: { id: r.product.id, name: r.product.name },
        variant: r.variantId
          ? (r.product.variants.find((v) => v.id === r.variantId) ?? null)
          : null,
      }));
    });
  }

  async saveMappings(
    auth: AuthContext,
    channelId: string,
    input: z.infer<typeof deliveryMappingSaveSchema>,
    meta: RequestMeta,
  ): Promise<DeliveryMappingRow[]> {
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.channelFor(tx, auth, channelId, 'delivery.manage');
      const productIds = [...new Set(input.rows.map((r) => r.productId))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, tenantId, deletedAt: null },
        select: { id: true, variants: { where: { isActive: true }, select: { id: true } } },
      });
      input.rows.forEach((r, i) => {
        const p = products.find((x) => x.id === r.productId);
        const fail = (message: string, field: string) => {
          throw new BadRequestException({
            message,
            details: [{ path: `rows.${i}.${field}`, message }],
          });
        };
        if (!p) fail('Ürün bulunamadı.', 'productId');
        if (r.variantId && !p!.variants.some((v) => v.id === r.variantId))
          fail('Seçenek bulunamadı.', 'variantId');
        if (!r.variantId && p!.variants.length > 0)
          fail('Bu ürün için seçenek (porsiyon) seçin.', 'variantId');
      });
      await tx.deliveryProductMap.deleteMany({ where: { channelId } });
      if (input.rows.length) {
        await tx.deliveryProductMap.createMany({
          data: input.rows.map((r) => ({ tenantId, channelId, ...r })),
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: c.branchId,
        actorUserId: auth.userId,
        action: 'delivery.mapping_saved',
        entityType: 'delivery_channel',
        entityId: channelId,
        after: { rows: input.rows.length },
        meta,
      });
    });
    return this.mappings(auth, channelId);
  }

  // --- order intake ----------------------------------------------------------------------

  /**
   * Signed CosmosPos webhook: `X-CosmosPos-Timestamp` (unix seconds) and
   * `X-CosmosPos-Signature: sha256=<hex HMAC of "timestamp.rawBody" with the channel secret>`.
   */
  async webhook(
    channelId: string,
    rawBody: Buffer | undefined,
    headers: { timestamp?: string; signature?: string },
  ): Promise<{ status: 'created' | 'duplicate' | 'cancelled' | 'ignored'; orderId?: string }> {
    const channel = await this.prisma.withSystem((tx) =>
      tx.deliveryChannel.findUnique({
        where: { id: channelId },
        select: {
          id: true,
          tenantId: true,
          status: true,
          encryptedWebhookSecret: true,
          provider: true,
        },
      }),
    );
    // Same answer for unknown channels and bad signatures: no channel enumeration.
    const deny = () => new UnauthorizedException('İmza doğrulanamadı.');
    if (!channel || !rawBody) throw deny();
    const ts = Number(headers.timestamp);
    if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) throw deny();
    const secret = this.crypto.decrypt(channel.encryptedWebhookSecret, this.secretAad(channel.id));
    const expected = createHmac('sha256', secret).update(`${ts}.`).update(rawBody).digest();
    const given = Buffer.from((headers.signature ?? '').replace(/^sha256=/, ''), 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw deny();
    if (channel.status === 'disabled') {
      throw new ServiceUnavailableException('Kanal kapalı; sipariş alınmıyor.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Geçersiz JSON.');
    }
    const body = deliveryWebhookSchema.safeParse(parsed);
    if (!body.success) {
      await this.channelError(
        channel.tenantId,
        channel.id,
        'Webhook gövdesi beklenen biçimde değil.',
      );
      throw new BadRequestException({
        message: 'Geçersiz sipariş verisi.',
        details: body.error.issues,
      });
    }
    if (body.data.event === 'order.cancelled') {
      const r = await this.platformCancel(
        channel.tenantId,
        channel.id,
        body.data.externalOrderId,
        body.data.reason,
      );
      return r ? { status: 'cancelled', orderId: r } : { status: 'ignored' };
    }
    return this.ingest(channel.tenantId, channel.id, body.data);
  }

  async channelError(tenantId: string, channelId: string, message: string) {
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.deliveryChannel.update({
        where: { id: channelId },
        data: { lastError: message.slice(0, 500), lastErrorAt: new Date() },
      }),
    );
  }

  /** Creates an order from a normalized platform order. Idempotent per platform order id. */
  async ingest(
    tenantId: string,
    channelId: string,
    order: z.infer<typeof deliveryWebhookOrderSchema> | PlatformOrder,
  ): Promise<{ status: 'created' | 'duplicate'; orderId: string }> {
    try {
      return await this.prisma.withTenant(tenantId, async (tx) => {
        await tx.$queryRaw`SELECT id FROM delivery_channels WHERE id = ${channelId}::uuid FOR UPDATE`;
        const channel = await tx.deliveryChannel.findUniqueOrThrow({ where: { id: channelId } });
        const existing = await tx.order.findFirst({
          where: { channelId, externalOrderId: order.externalOrderId },
          select: { id: true },
        });
        if (existing) return { status: 'duplicate' as const, orderId: existing.id };

        const maps = await tx.deliveryProductMap.findMany({
          where: { channelId, externalCode: { in: order.items.map((i) => i.externalCode) } },
        });
        const missing = [...new Set(order.items.map((i) => i.externalCode))].filter(
          (code) => !maps.some((m) => m.externalCode === code),
        );
        if (missing.length) {
          throw new UnprocessableEntityException({
            message: `Eşleştirilmemiş platform ürünü: ${missing.join(', ')}`,
            details: { code: 'unmapped_products', externalCodes: missing },
          });
        }
        const id = await this.place(tx, channel, {
          externalOrderId: order.externalOrderId,
          lines: order.items.map((i) => {
            const m = maps.find((x) => x.externalCode === i.externalCode)!;
            return {
              productId: m.productId,
              variantId: m.variantId,
              modifierIds: [],
              removedIngredientIds: [],
              quantity: i.quantity,
              note: i.note,
            };
          }),
          note: order.note,
          totalMinor: order.totalMinor,
          delivery: order.delivery,
          userId: null,
        });
        return { status: 'created' as const, orderId: id };
      });
    } catch (err) {
      if (err instanceof UnprocessableEntityException || err instanceof BadRequestException) {
        const res = err.getResponse() as { message?: string };
        await this.channelError(tenantId, channelId, res.message ?? 'Sipariş alınamadı.');
        await this.prisma.withTenant(tenantId, async (tx) => {
          const c = await tx.deliveryChannel.findUniqueOrThrow({ where: { id: channelId } });
          const title = `${PROVIDER_NAMES[c.provider]} siparişi alınamadı (${order.externalOrderId.slice(0, 60)})`;
          // The same order is tried again on every poll: ring the bell once.
          if (await tx.notification.findFirst({ where: { tenantId, title } })) return;
          await this.notifications.notifyUsers(
            tx,
            await this.notifications.tenantUsersWith(tx, tenantId, 'delivery.manage'),
            {
              tenantId,
              branchId: c.branchId,
              type: 'system',
              title,
              body: res.message ?? null,
              data: { href: '/app/delivery' },
            },
          );
        });
      }
      throw err;
    }
  }

  private async place(
    tx: Tx,
    channel: {
      id: string;
      tenantId: string;
      branchId: string;
      provider: DeliveryProvider;
      autoAccept: boolean;
    },
    input: {
      externalOrderId: string;
      lines: z.infer<typeof deliveryManualOrderSchema>['items'];
      note: string | null;
      totalMinor: number | null;
      delivery: DeliveryInfo | null;
      userId: string | null;
    },
  ): Promise<string> {
    const orderId = await this.orders.placeForChannel(tx, {
      tenantId: channel.tenantId,
      branchId: channel.branchId,
      source: channel.provider,
      idempotencyKey: orderKey(channel.id, input.externalOrderId),
      note: input.note,
      items: input.lines,
      actor: input.userId ? { type: 'user', userId: input.userId } : { type: 'system' },
      needsAcceptance: !channel.autoAccept,
      channel: {
        channelId: channel.id,
        externalOrderId: input.externalOrderId,
        externalTotalMinor: input.totalMinor,
        deliveryInfo: input.delivery as Prisma.InputJsonValue | null,
      },
    });
    await tx.deliveryChannel.update({
      where: { id: channel.id },
      data: { lastOrderAt: new Date() },
    });
    if (channel.autoAccept) await enqueueDelivery(tx, orderId, 'accept');
    return orderId;
  }

  /** Staff key in an order shown on the platform's own tablet. */
  async manualOrder(
    auth: AuthContext,
    channelId: string,
    input: z.infer<typeof deliveryManualOrderSchema>,
    meta: RequestMeta,
  ): Promise<{ orderId: string }> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.channelFor(tx, auth, channelId, 'order.create');
      if (c.status === 'disabled') throw new ConflictException('Bu kanal kapalı.');
      const dup = await tx.order.findFirst({
        where: { channelId, externalOrderId: input.externalOrderId },
        select: { id: true },
      });
      if (dup) throw new ConflictException('Bu platform sipariş numarası zaten kayıtlı.');
      const orderId = await this.place(tx, c, {
        externalOrderId: input.externalOrderId,
        lines: input.items,
        note: input.note,
        totalMinor: input.totalMinor,
        delivery: input.delivery,
        userId: auth.userId,
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: c.branchId,
        actorUserId: auth.userId,
        action: 'delivery.order_entered',
        entityType: 'order',
        entityId: orderId,
        after: { provider: c.provider, externalOrderId: input.externalOrderId },
        meta,
      });
      return { orderId };
    });
  }

  // --- status handling -------------------------------------------------------------------

  private async lockChannelOrder(tx: Tx, auth: AuthContext, orderId: string, permission: string) {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const o = await tx.order.findFirst({
      where: { id: orderId, channelId: { not: null } },
      select: {
        id: true,
        branchId: true,
        channelId: true,
        status: true,
        checkId: true,
        externalOrderId: true,
      },
    });
    if (!o || !canAccessBranch(auth, o.branchId))
      throw new NotFoundException('Sipariş bulunamadı.');
    if (!can(auth, permission, o.branchId))
      throw new ForbiddenException('Bu işlem için yetkiniz yok.');
    return o as typeof o & { channelId: string; checkId: string };
  }

  async accept(auth: AuthContext, orderId: string): Promise<DeliveryBoardOrder> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      await this.lockChannelOrder(tx, auth, orderId, 'order.update');
      await this.orders.acceptInTx(tx, tenantId, orderId, auth.userId);
      await enqueueDelivery(tx, orderId, 'accept');
      return this.boardOrder(tx, orderId);
    });
  }

  async reject(
    auth: AuthContext,
    orderId: string,
    input: z.infer<typeof deliveryRejectSchema>,
    meta: RequestMeta,
  ): Promise<DeliveryBoardOrder> {
    const tenantId = tenantOf(auth);
    const { reason } = input;
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await this.lockChannelOrder(tx, auth, orderId, 'order.cancel');
      const to =
        o.status === 'pending_acceptance' || o.status === 'placed' ? 'rejected' : 'cancelled';
      await this.orders.stopInTx(tx, tenantId, orderId, to, auth.userId, reason);
      await this.voidEmptyCheck(tx, o.checkId);
      await enqueueDelivery(tx, orderId, 'reject', {
        reason: input.reason,
        ...(input.reasonId ? { reasonId: input.reasonId } : {}),
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: o.branchId,
        actorUserId: auth.userId,
        action: `order.${to}`,
        entityType: 'order',
        entityId: orderId,
        after: { reason, externalOrderId: o.externalOrderId },
        meta,
      });
      return this.boardOrder(tx, orderId);
    });
  }

  /** The platform cancelled the order (e.g. customer cancellation). */
  async platformCancel(
    tenantId: string,
    channelId: string,
    externalOrderId: string,
    reason: string | null,
  ) {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await tx.order.findFirst({
        where: { channelId, externalOrderId },
        select: { id: true, status: true, checkId: true },
      });
      if (!o || ['cancelled', 'rejected', 'completed'].includes(o.status)) return null;
      if (['picked_up', 'served'].includes(o.status)) return null; // already with the courier
      await this.orders.stopInTx(
        tx,
        tenantId,
        o.id,
        'cancelled',
        null,
        reason ?? 'Platform iptal etti',
      );
      if (o.checkId) await this.voidEmptyCheck(tx, o.checkId);
      return o.id;
    });
  }

  private async voidEmptyCheck(tx: Tx, checkId: string | null) {
    if (!checkId) return;
    const c = await tx.check.findUniqueOrThrow({
      where: { id: checkId },
      select: { totalMinor: true, paidMinor: true, status: true },
    });
    if (c.totalMinor === 0 && c.paidMinor === 0 && c.status === 'open') {
      await tx.check.update({
        where: { id: checkId },
        data: { status: 'void', closedAt: new Date() },
      });
    }
  }

  /**
   * Courier picked the order up: items leave the kitchen, the platform's
   * prepayment is recorded (method "online", provider = platform) and the order completes.
   */
  async handoff(
    auth: AuthContext,
    orderId: string,
    meta: RequestMeta,
  ): Promise<DeliveryBoardOrder> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const o = await this.lockChannelOrder(tx, auth, orderId, 'order.update');
      if (o.status !== 'ready') throw new ConflictException('Sipariş henüz hazır değil.');
      const channel = await tx.deliveryChannel.findUniqueOrThrow({ where: { id: o.channelId } });
      await tx.orderItem.updateMany({
        where: { orderId, status: 'ready' },
        data: { status: 'picked_up' },
      });
      await syncOrderStatus(tx, tenantId, orderId, auth.userId);

      await tx.$queryRaw`SELECT id FROM checks WHERE id = ${o.checkId}::uuid FOR UPDATE`;
      const check = await tx.check.findUniqueOrThrow({
        where: { id: o.checkId },
        select: { id: true, totalMinor: true, paidMinor: true, currency: true },
      });
      const due = check.totalMinor - check.paidMinor;
      const info = (
        await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { deliveryInfo: true } })
      ).deliveryInfo as DeliveryInfo | null;
      // Our own courier brings the money back; otherwise the platform pays us.
      const atDoor = info?.courier === 'platform' ? null : info?.paymentType;
      const method =
        atDoor === 'cash'
          ? ('cash' as const)
          : atDoor === 'card'
            ? ('card_manual' as const)
            : atDoor === 'on_delivery'
              ? ('other' as const)
              : ('online' as const);
      const now = new Date();
      if (due > 0) {
        const payment = await tx.payment.create({
          data: {
            tenantId,
            branchId: o.branchId,
            checkId: check.id,
            orderId,
            method,
            status: 'succeeded',
            amountMinor: due,
            currency: check.currency,
            provider: channel.provider,
            // (provider, providerPaymentId) is globally unique; platform order numbers are
            // only unique per store, so the reference is our order id.
            providerPaymentId: orderId,
            idempotencyKey: `dlv-pay-${orderId}`,
            collectedById: auth.userId,
            collectedAt: now,
            metadata: {
              channelId: channel.id,
              externalOrderId: o.externalOrderId,
              note: method === 'online' ? 'Platform ön ödemesi' : 'Kapıda ödeme',
            },
          },
          select: { id: true },
        });
        await tx.paymentTransaction.create({
          data: {
            tenantId,
            paymentId: payment.id,
            type: 'record',
            status: 'succeeded',
            amountMinor: due,
            providerRef: o.externalOrderId,
          },
        });
        await tx.check.update({
          where: { id: check.id },
          data: { paidMinor: check.paidMinor + due, status: 'paid', closedAt: now },
        });
        await onCheckPaid(tx, tenantId, o.branchId, check.id, auth.userId);
      }
      await tx.orderStatusHistory.create({
        data: {
          tenantId,
          orderId,
          fromStatus: 'picked_up',
          toStatus: 'completed',
          actorType: 'user',
          actorUserId: auth.userId,
          reason: 'Kuryeye teslim edildi',
        },
      });
      await tx.order.update({
        where: { id: orderId },
        data: { status: 'completed', completedAt: now, paymentStatus: 'paid' },
      });
      await enqueueDelivery(tx, orderId, 'picked_up');
      await this.audit.record(tx, {
        tenantId,
        branchId: o.branchId,
        actorUserId: auth.userId,
        action: 'delivery.handed_off',
        entityType: 'order',
        entityId: orderId,
        after: { provider: channel.provider, externalOrderId: o.externalOrderId, amountMinor: due },
        meta,
      });
      return this.boardOrder(tx, orderId);
    });
  }

  // --- board -----------------------------------------------------------------------------

  private toBoard(o: BoardRow): DeliveryBoardOrder {
    const ref = platformRef(o.deliveryInfo);
    const d = o.deliveryInfo as DeliveryInfo | null;
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      provider: o.source as DeliveryProvider,
      channelId: o.channelId!,
      externalOrderId: o.externalOrderId!,
      status: o.status,
      totalMinor: o.totalMinor,
      externalTotalMinor: o.externalTotalMinor,
      customerNote: o.customerNote,
      // Field by field: the platform reference next to these stays on the server.
      delivery: d
        ? {
            customerName: d.customerName,
            phone: d.phone,
            address: d.address,
            courier: d.courier,
            paymentNote: d.paymentNote,
            displayCode: d.displayCode ?? null,
            paymentType: d.paymentType ?? null,
          }
        : null,
      items: o.items.map((i) => ({
        name: i.productName,
        variant: i.variantName,
        quantity: i.quantity,
        status: i.status,
      })),
      createdAt: o.createdAt.toISOString(),
      acceptedAt: o.acceptedAt?.toISOString() ?? null,
      readyAt: o.readyAt?.toISOString() ?? null,
      pendingSync: o.outbox.filter((x) => x.status !== 'sent'),
      connected: ref !== null,
      canMarkDelivered:
        o.status === 'completed' &&
        (o.source === 'trendyol' || o.source === 'getir') &&
        (ref?.ownCourier === true || (o.source === 'trendyol' && ref?.pickup === true)) &&
        !o.outbox.some((x) => x.action === 'delivered'),
    };
  }

  private async boardOrder(tx: Tx, orderId: string) {
    return this.toBoard(
      await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: BOARD_SELECT }),
    );
  }

  async board(auth: AuthContext, branchId?: string): Promise<DeliveryBoard> {
    const tenantId = tenantOf(auth);
    if (branchId) {
      assertBranchAccess(auth, branchId);
      assertCan(auth, 'order.view', branchId);
    } else {
      assertCan(auth, 'order.view');
    }
    const channels = await this.channels(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const where: Prisma.OrderWhereInput = {
        tenantId,
        channelId: { not: null },
        ...(branchId ? { branchId } : branchWhere(auth, 'order.view')),
      };
      const [active, recent] = await Promise.all([
        tx.order.findMany({
          where: { ...where, status: { in: [...ACTIVE_STATUSES] } },
          orderBy: { createdAt: 'asc' },
          take: 200,
          select: BOARD_SELECT,
        }),
        tx.order.findMany({
          where: {
            ...where,
            status: { in: ['completed', 'cancelled', 'rejected'] },
            updatedAt: { gte: new Date(Date.now() - 86_400_000) },
          },
          orderBy: { updatedAt: 'desc' },
          take: 50,
          select: BOARD_SELECT,
        }),
      ]);
      return {
        channels: branchId ? channels.filter((c) => c.branch.id === branchId) : channels,
        orders: active.map((o) => this.toBoard(o)),
        recent: recent.map((o) => this.toBoard(o)),
      };
    });
  }
}

export const PROVIDER_NAMES: Record<DeliveryProvider, string> = {
  yemeksepeti: 'Yemeksepeti',
  getir: 'Getir Yemek',
  trendyol: 'Trendyol Yemek',
  migros: 'Migros Yemek',
};
