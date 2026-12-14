import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  CheckFiscalView,
  FiscalBasket,
  FiscalBridgeJob,
  FiscalBridgeTokenIssued,
  FiscalConnection,
  FiscalDeviceView,
  FiscalReceiptView,
  FiscalSettingsView,
} from '@cosmospos/types';
import {
  FISCAL_BRANDS,
  FISCAL_READY_BRANDS,
  type fiscalBridgeResultSchema,
  type fiscalDeviceSaveSchema,
  type fiscalReceiptResolveSchema,
} from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, canAccessBranch, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';
import { BasketError, buildBasket } from './basket.js';

/** A bridge reports in every ~30 s; after this long it counts as offline. */
export const BRIDGE_ONLINE_MS = 2 * 60_000;
/** A receipt handed to a bridge without an answer for this long becomes `unknown`. */
export const SENDING_TIMEOUT_MS = 5 * 60_000;

const TOKEN_PREFIX = 'okc_';
export interface BridgeDevice {
  id: string;
  tenantId: string;
  isActive: boolean;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const DEVICE_SELECT = {
  id: true,
  name: true,
  brand: true,
  model: true,
  serialNo: true,
  connection: true,
  departments: true,
  isActive: true,
  bridgeTokenHash: true,
  bridgeTokenHint: true,
  bridgeVersion: true,
  lastSeenAt: true,
  createdAt: true,
  branch: { select: { id: true, name: true } },
} satisfies Prisma.FiscalDeviceSelect;
type DeviceRow = Prisma.FiscalDeviceGetPayload<{ select: typeof DEVICE_SELECT }>;

const RECEIPT_SELECT = {
  id: true,
  checkId: true,
  status: true,
  totalMinor: true,
  attempts: true,
  fiscalNo: true,
  zNo: true,
  errorMessage: true,
  createdAt: true,
  completedAt: true,
  device: { select: { id: true, name: true } },
} satisfies Prisma.FiscalReceiptSelect;
type ReceiptRow = Prisma.FiscalReceiptGetPayload<{ select: typeof RECEIPT_SELECT }>;

const online = (lastSeenAt: Date | null, now = Date.now()) =>
  !!lastSeenAt && now - lastSeenAt.getTime() < BRIDGE_ONLINE_MS;

function deviceView(d: DeviceRow): FiscalDeviceView {
  return {
    id: d.id,
    branch: d.branch,
    name: d.name,
    brand: d.brand,
    model: d.model,
    serialNo: d.serialNo,
    connection: d.connection as FiscalConnection,
    departments: d.departments as Record<string, number>,
    isActive: d.isActive,
    bridge: {
      paired: !!d.bridgeTokenHash,
      hint: d.bridgeTokenHash ? d.bridgeTokenHint : null,
      version: d.bridgeTokenHash ? d.bridgeVersion : null,
      lastSeenAt: d.bridgeTokenHash ? (d.lastSeenAt?.toISOString() ?? null) : null,
      online: !!d.bridgeTokenHash && online(d.lastSeenAt),
    },
    createdAt: d.createdAt.toISOString(),
  };
}

function receiptView(r: ReceiptRow): FiscalReceiptView {
  return {
    id: r.id,
    checkId: r.checkId,
    device: r.device,
    status: r.status,
    totalMinor: r.totalMinor,
    attempts: r.attempts,
    fiscalNo: r.fiscalNo,
    zNo: r.zNo,
    errorMessage: r.errorMessage,
    createdAt: r.createdAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
  };
}

/**
 * Cash registers (ÖKC): the restaurant's devices, the receipts queued for them and the
 * bridge protocol a local agent or a maker's cloud uses to print them. CosmosPos never
 * claims a receipt was printed unless the bridge (or a cashier, from the device) says so.
 */
@Injectable()
export class FiscalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  // --- Devices (restaurant settings) -------------------------------------------------

  async settings(auth: AuthContext): Promise<FiscalSettingsView> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    const devices = await this.prisma.withTenant(tenantId, (tx) =>
      tx.fiscalDevice.findMany({
        where: { tenantId },
        orderBy: [{ branch: { name: 'asc' } }, { name: 'asc' }],
        select: DEVICE_SELECT,
      }),
    );
    return {
      brands: FISCAL_BRANDS.map((b) => ({ ...b, ready: FISCAL_READY_BRANDS.includes(b.key) })),
      devices: devices.map(deviceView),
    };
  }

  async saveDevice(
    auth: AuthContext,
    id: string | null,
    input: z.infer<typeof fiscalDeviceSaveSchema>,
    meta: RequestMeta,
  ): Promise<FiscalDeviceView> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw new NotFoundException('Şube bulunamadı.');
      const clash = await tx.fiscalDevice.findFirst({
        where: { tenantId, serialNo: input.serialNo, ...(id ? { id: { not: id } } : {}) },
        select: { id: true },
      });
      if (clash) throw new ConflictException('Bu mali sicil no ile kayıtlı bir cihaz zaten var.');

      const data = {
        branchId: input.branchId,
        name: input.name,
        brand: input.brand,
        model: input.model || null,
        serialNo: input.serialNo,
        connection: input.connection,
        departments: input.departments,
        isActive: input.isActive,
      };
      let device: DeviceRow;
      if (id) {
        const before = await tx.fiscalDevice.findFirst({
          where: { id, tenantId },
          select: { id: true, branchId: true, serialNo: true },
        });
        if (!before) throw new NotFoundException('Cihaz bulunamadı.');
        if (before.branchId !== input.branchId || before.serialNo !== input.serialNo) {
          const pending = await tx.fiscalReceipt.count({
            where: { deviceId: id, status: { in: ['queued', 'sending', 'unknown'] } },
          });
          if (pending) {
            throw new ConflictException(
              'Cihazda sonuçlanmamış fiş var; şubesi veya sicil no şimdi değiştirilemez.',
            );
          }
        }
        device = await tx.fiscalDevice.update({ where: { id }, data, select: DEVICE_SELECT });
      } else {
        device = await tx.fiscalDevice.create({
          data: { ...data, tenantId, createdById: auth.userId },
          select: DEVICE_SELECT,
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: device.branch.id,
        actorUserId: auth.userId,
        action: id ? 'fiscal_device.updated' : 'fiscal_device.created',
        entityType: 'fiscal_device',
        entityId: device.id,
        after: { ...data, departments: input.departments },
        meta,
      });
      return deviceView(device);
    });
  }

  /** Issues a new bridge token (the old one stops working). Returned once. */
  async issueBridgeToken(
    auth: AuthContext,
    id: string,
    meta: RequestMeta,
  ): Promise<FiscalBridgeTokenIssued> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const hint = token.slice(-4);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const d = await tx.fiscalDevice.findFirst({
        where: { id, tenantId },
        select: { id: true, branchId: true },
      });
      if (!d) throw new NotFoundException('Cihaz bulunamadı.');
      await tx.fiscalDevice.update({
        where: { id },
        data: {
          bridgeTokenHash: hashToken(token),
          bridgeTokenHint: hint,
          bridgeVersion: null,
          lastSeenAt: null,
        },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: d.branchId,
        actorUserId: auth.userId,
        action: 'fiscal_device.bridge_token_issued',
        entityType: 'fiscal_device',
        entityId: id,
        after: { hint },
        meta,
      });
    });
    return { token, hint };
  }

  async revokeBridge(auth: AuthContext, id: string, meta: RequestMeta): Promise<FiscalDeviceView> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const d = await tx.fiscalDevice.findFirst({ where: { id, tenantId }, select: { id: true } });
      if (!d) throw new NotFoundException('Cihaz bulunamadı.');
      const device = await tx.fiscalDevice.update({
        where: { id },
        data: {
          bridgeTokenHash: null,
          bridgeTokenHint: null,
          bridgeVersion: null,
          lastSeenAt: null,
        },
        select: DEVICE_SELECT,
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: device.branch.id,
        actorUserId: auth.userId,
        action: 'fiscal_device.bridge_revoked',
        entityType: 'fiscal_device',
        entityId: id,
        meta,
      });
      return deviceView(device);
    });
  }

  // --- Receipts (till) -----------------------------------------------------------------

  /** Receipts left `sending` too long: their outcome is unknown, never retried by itself. */
  private async expireSending(tx: Tx, where: Prisma.FiscalReceiptWhereInput): Promise<void> {
    await tx.fiscalReceipt.updateMany({
      where: {
        ...where,
        status: 'sending',
        claimedAt: { lt: new Date(Date.now() - SENDING_TIMEOUT_MS) },
      },
      data: {
        status: 'unknown',
        errorMessage:
          'Yazar kasadan yanıt gelmedi; fişin basılıp basılmadığını cihazdan kontrol edin.',
      },
    });
  }

  private async checkFor(tx: Tx, auth: AuthContext, checkId: string, permission: string) {
    const c = await tx.check.findFirst({
      where: { id: checkId },
      select: { id: true, branchId: true },
    });
    if (!c || !canAccessBranch(auth, c.branchId))
      throw new NotFoundException('Adisyon bulunamadı.');
    assertCan(auth, permission, c.branchId);
    return c;
  }

  private async checkView(tx: Tx, tenantId: string, branchId: string, checkId: string) {
    await this.expireSending(tx, { checkId });
    // Sequential: one transaction runs one query at a time.
    const devices = await tx.fiscalDevice.findMany({
      where: { tenantId, branchId, isActive: true, bridgeTokenHash: { not: null } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, brand: true, lastSeenAt: true },
    });
    const receipts = await tx.fiscalReceipt.findMany({
      where: { checkId },
      orderBy: { createdAt: 'asc' },
      select: RECEIPT_SELECT,
    });
    return {
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        online: online(d.lastSeenAt),
        ready: FISCAL_READY_BRANDS.includes(d.brand),
      })),
      receipts: receipts.map(receiptView),
    };
  }

  async forCheck(auth: AuthContext, checkId: string): Promise<CheckFiscalView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.checkFor(tx, auth, checkId, 'check.view');
      return this.checkView(tx, tenantId, c.branchId, checkId);
    });
  }

  async send(
    auth: AuthContext,
    checkId: string,
    deviceId: string,
    meta: RequestMeta,
  ): Promise<CheckFiscalView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const c = await this.checkFor(tx, auth, checkId, 'payment.collect');
      // One print request per check at a time.
      await tx.$queryRaw`SELECT id FROM checks WHERE id = ${checkId}::uuid FOR UPDATE`;
      await this.expireSending(tx, { checkId });

      const device = await tx.fiscalDevice.findFirst({
        where: { id: deviceId, tenantId, branchId: c.branchId },
        select: {
          id: true,
          isActive: true,
          departments: true,
          bridgeTokenHash: true,
          lastSeenAt: true,
        },
      });
      if (!device) throw new NotFoundException('Yazar kasa bulunamadı.');
      if (!device.isActive) throw new UnprocessableEntityException('Bu yazar kasa kullanım dışı.');
      if (!device.bridgeTokenHash || !online(device.lastSeenAt)) {
        throw new UnprocessableEntityException(
          'Yazar kasa bağlantısı çevrim dışı; köprü programının çalıştığını kontrol edin.',
        );
      }
      const live = await tx.fiscalReceipt.findFirst({
        where: { checkId, status: { not: 'failed' } },
        select: { status: true },
      });
      if (live) {
        throw new ConflictException(
          live.status === 'printed'
            ? 'Bu adisyonun mali fişi zaten basıldı.'
            : 'Bu adisyon için bekleyen bir yazar kasa işlemi var.',
        );
      }

      const check = await tx.check.findUniqueOrThrow({
        where: { id: checkId },
        select: {
          checkNumber: true,
          currency: true,
          status: true,
          totalMinor: true,
          paidMinor: true,
          discountMinor: true,
          serviceChargeMinor: true,
          refundedMinor: true,
          items: {
            where: { isVoided: false },
            orderBy: { createdAt: 'asc' },
            select: {
              quantity: true,
              amountMinor: true,
              orderItem: { select: { productName: true, variantName: true, taxRateBps: true } },
            },
          },
          payments: {
            select: { method: true, status: true, amountMinor: true, refundedMinor: true },
          },
        },
      });
      let basket: FiscalBasket;
      try {
        basket = buildBasket(
          {
            ...check,
            lines: check.items.map((i) => ({
              name: i.orderItem.variantName
                ? `${i.orderItem.productName} (${i.orderItem.variantName})`
                : i.orderItem.productName,
              quantity: i.quantity,
              amountMinor: i.amountMinor,
              taxRateBps: i.orderItem.taxRateBps,
            })),
          },
          device.departments as Record<string, number>,
        );
      } catch (e) {
        if (e instanceof BasketError) throw new UnprocessableEntityException(e.message);
        throw e;
      }

      const receipt = await tx.fiscalReceipt.create({
        data: {
          tenantId,
          branchId: c.branchId,
          checkId,
          deviceId,
          basket: basket as unknown as Prisma.InputJsonValue,
          totalMinor: basket.totalMinor,
          requestedById: auth.userId,
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        tenantId,
        branchId: c.branchId,
        actorUserId: auth.userId,
        action: 'fiscal_receipt.queued',
        entityType: 'fiscal_receipt',
        entityId: receipt.id,
        after: { checkId, deviceId, totalMinor: basket.totalMinor },
        meta,
      });
      return this.checkView(tx, tenantId, c.branchId, checkId);
    });
  }

  /** A cashier settles a receipt the bridge never answered for, after looking at the device. */
  async resolve(
    auth: AuthContext,
    receiptId: string,
    input: z.infer<typeof fiscalReceiptResolveSchema>,
    meta: RequestMeta,
  ): Promise<CheckFiscalView> {
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const r = await tx.fiscalReceipt.findFirst({
        where: { id: receiptId, tenantId },
        select: { id: true, branchId: true, checkId: true },
      });
      if (!r || !canAccessBranch(auth, r.branchId)) throw new NotFoundException('Fiş bulunamadı.');
      assertCan(auth, 'payment.refund', r.branchId);
      await this.expireSending(tx, { id: receiptId });
      const done = await tx.fiscalReceipt.updateMany({
        where: { id: receiptId, status: 'unknown' },
        data:
          input.outcome === 'printed'
            ? {
                status: 'printed',
                fiscalNo: input.fiscalNo,
                errorMessage: null,
                resolvedById: auth.userId,
                completedAt: new Date(),
              }
            : {
                status: 'failed',
                errorMessage: 'Kasiyer, fişin cihazda basılmadığını bildirdi.',
                resolvedById: auth.userId,
                completedAt: new Date(),
              },
      });
      if (!done.count) {
        throw new ConflictException('Yalnızca sonucu bilinmeyen bir fiş elle sonuçlandırılabilir.');
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: r.branchId,
        actorUserId: auth.userId,
        action: 'fiscal_receipt.resolved',
        entityType: 'fiscal_receipt',
        entityId: receiptId,
        after: input,
        meta,
      });
      return this.checkView(tx, tenantId, r.branchId, r.checkId);
    });
  }

  // --- Bridge protocol ---------------------------------------------------------------

  /** The device a bridge token belongs to, if its restaurant may still use the till. */
  async authenticateBridge(authorization: string | undefined): Promise<BridgeDevice> {
    const token = /^Bearer (okc_[A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException('Geçersiz köprü anahtarı.');
    const device = await this.prisma.withSystem((tx) =>
      tx.fiscalDevice.findUnique({
        where: { bridgeTokenHash: hashToken(token) },
        select: { id: true, tenantId: true, isActive: true },
      }),
    );
    if (!device) throw new UnauthorizedException('Geçersiz köprü anahtarı.');
    const ent = await this.entitlements.get(device.tenantId);
    if (!ent.usable || !ent.modules.includes('module.pos')) {
      throw new UnauthorizedException('İşletmenin kasa modülü kullanılamıyor.');
    }
    return device;
  }

  async heartbeat(
    device: BridgeDevice,
    version: string,
  ): Promise<{ deviceId: string; serialNo: string; isActive: boolean; queued: number }> {
    return this.prisma.withTenant(device.tenantId, async (tx) => {
      const d = await tx.fiscalDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date(), bridgeVersion: version },
        select: { id: true, serialNo: true, isActive: true },
      });
      const queued = await tx.fiscalReceipt.count({
        where: { deviceId: device.id, status: 'queued' },
      });
      return { deviceId: d.id, serialNo: d.serialNo, isActive: d.isActive, queued };
    });
  }

  /** Hands the oldest queued receipt to the bridge, or null when there is none. */
  async claim(device: BridgeDevice): Promise<FiscalBridgeJob | null> {
    if (!device.isActive) return null;
    return this.prisma.withTenant(device.tenantId, async (tx) => {
      await tx.fiscalDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      });
      await this.expireSending(tx, { deviceId: device.id });
      // Strictly one at a time: a register prints receipts in order.
      const busy = await tx.fiscalReceipt.count({
        where: { deviceId: device.id, status: 'sending' },
      });
      if (busy) return null;
      const [next] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fiscal_receipts
        WHERE device_id = ${device.id}::uuid AND status = 'queued'
        ORDER BY created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!next) return null;
      const r = await tx.fiscalReceipt.update({
        where: { id: next.id },
        data: { status: 'sending', claimedAt: new Date(), attempts: { increment: 1 } },
        select: {
          id: true,
          basket: true,
          device: { select: { serialNo: true, brand: true, model: true, connection: true } },
        },
      });
      return {
        id: r.id,
        device: { ...r.device, connection: r.device.connection as FiscalConnection },
        basket: r.basket as unknown as FiscalBasket,
      };
    });
  }

  async result(
    device: BridgeDevice,
    receiptId: string,
    input: z.infer<typeof fiscalBridgeResultSchema>,
  ): Promise<{ status: string }> {
    return this.prisma.withTenant(device.tenantId, async (tx) => {
      const r = await tx.fiscalReceipt.findFirst({
        where: { id: receiptId, deviceId: device.id },
        select: { id: true, status: true, fiscalNo: true, resolvedById: true, branchId: true },
      });
      if (!r) throw new NotFoundException('Fiş bulunamadı.');
      // A repeated report of the same outcome is fine (the bridge may retry on a timeout).
      if (r.status === 'printed' && input.status === 'printed' && r.fiscalNo === input.fiscalNo) {
        return { status: r.status };
      }
      if (r.status === 'failed' && input.status === 'failed' && !r.resolvedById) {
        return { status: r.status };
      }
      // A late answer still settles an `unknown` receipt nobody has settled by hand.
      if (!(r.status === 'sending' || (r.status === 'unknown' && !r.resolvedById))) {
        throw new ConflictException('Bu fiş için sonuç zaten kaydedildi.');
      }
      await tx.fiscalReceipt.update({
        where: { id: receiptId },
        data:
          input.status === 'printed'
            ? {
                status: 'printed',
                fiscalNo: input.fiscalNo,
                zNo: input.zNo || null,
                errorMessage: null,
                completedAt: new Date(),
              }
            : { status: 'failed', errorMessage: input.error, completedAt: new Date() },
      });
      await tx.fiscalDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
      await this.audit.record(tx, {
        tenantId: device.tenantId,
        branchId: r.branchId,
        actorType: 'system',
        action: input.status === 'printed' ? 'fiscal_receipt.printed' : 'fiscal_receipt.failed',
        entityType: 'fiscal_receipt',
        entityId: receiptId,
        after: input,
      });
      return { status: input.status };
    });
  }
}
