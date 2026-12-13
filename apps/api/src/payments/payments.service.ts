import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { z } from 'zod';
import type {
  GuestPaymentOptions,
  GuestPaymentStarted,
  GuestPaymentStatus,
  PaymentProviderKey,
} from '@cosmospos/types';
import type { guestPaymentSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import type { RequestMeta } from '../common/request-meta.js';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { onCheckPaid } from '../inventory/stock-flow.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { settleSession } from '../orders/checks.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { ResolvedQr } from '../tables/public-menu.service.js';
import { iyzicoWebhookValid } from './iyzico.js';
import {
  cleanIp,
  PaymentAccountsService,
  PROVIDER_NAMES,
  PROVIDERS,
} from './payment-accounts.service.js';
import { paymentIdFromOid, paytrCallbackValid } from './paytr.js';
import {
  ProviderRefusedError,
  ProviderUnreachableError,
  str,
  type ProviderResult,
  type RefundResult,
} from './providers.js';
import { applyRefund, CARD_PROVIDERS, isCardProvider } from './refunds.js';

/** Another guest's open payment page keeps its amount reserved this long. */
const RESERVE_MS = 10 * 60_000;
/** Payment pages live 30 minutes at both providers; later an unfinished payment expires. */
const FRAME_MS = 30 * 60_000;
const EXPIRE_MS = 45 * 60_000;
/** Give up on a payment whose provider stays unreachable. */
const ABANDON_MS = 24 * 3600_000;
const SWEEP_MS = 60_000;

interface Meta {
  guestKey?: string;
  reference?: string | null;
  kind?: 'redirect' | 'iframe' | 'form';
  url?: string;
  /** Signed bank form (no secrets: the hash only proves the order to the bank). */
  fields?: Record<string, string>;
  /** The browser has come back from the provider: never send it there again. */
  returned?: boolean;
}
const metaOf = (p: { metadata: Prisma.JsonValue }) => (p.metadata ?? {}) as Meta;

const OPEN_CHECK = ['open', 'partially_paid'] as const;
const SETTLED = ['succeeded', 'partially_refunded', 'refunded'];
const BY_CARD = { in: [...CARD_PROVIDERS] };
const tl = (minor: number) => `${(minor / 100).toFixed(2).replace('.', ',')} TL`;

/**
 * Guest card payments through the restaurant's own iyzico or PayTR merchant account.
 * The browser is never trusted: a payment only becomes "succeeded" after the provider
 * confirms it (signed notification or a server-to-server query) with our payment id,
 * the exact amount and the currency.
 */
@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsService.name);
  private timer: NodeJS.Timeout | undefined;
  private sweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly accounts: PaymentAccountsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.reconcile().catch((e: unknown) => this.logger.error(e));
    }, SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  // --- guest side ------------------------------------------------------------------------

  /** Unpaid checks of the table the guest ordered at; empty when they never ordered there. */
  private async guestChecks(tx: Tx, qr: ResolvedQr, guestKey: string) {
    const session = await tx.tableSession.findFirst({
      where: { tableId: qr.tableId, status: 'open', orders: { some: { guestKey } } },
      select: {
        checks: {
          where: { status: { in: [...OPEN_CHECK] } },
          orderBy: { openedAt: 'asc' },
          select: {
            id: true,
            checkNumber: true,
            totalMinor: true,
            paidMinor: true,
            currency: true,
            payments: {
              where: {
                status: 'pending',
                provider: BY_CARD,
                createdAt: { gt: new Date(Date.now() - RESERVE_MS) },
              },
              select: { amountMinor: true, metadata: true },
            },
            items: {
              where: { isVoided: false, orderItem: { order: { guestKey } } },
              select: { amountMinor: true },
            },
          },
        },
      },
    });
    return (session?.checks ?? [])
      .map((c) => {
        const reserved = c.payments
          .filter((p) => metaOf(p).guestKey !== guestKey)
          .reduce((n, p) => n + p.amountMinor, 0);
        const remainingMinor = Math.max(0, c.totalMinor - c.paidMinor - reserved);
        const mine = c.items.reduce((n, i) => n + i.amountMinor, 0);
        return {
          id: c.id,
          checkNumber: c.checkNumber,
          remainingMinor,
          mineMinor: Math.min(remainingMinor, mine),
          currency: c.currency,
        };
      })
      .filter((c) => c.remainingMinor > 0);
  }

  async guestOptions(qr: ResolvedQr, guestKey: string): Promise<GuestPaymentOptions> {
    return this.prisma.withTenant(qr.tenantId, async (tx) => {
      const account = await this.accounts.active(tx, qr.tenantId);
      // The open bill is shown either way: guests may pay it at the table.
      if (!account) {
        return {
          enabled: false,
          provider: null,
          sandbox: false,
          checks: await this.guestChecks(tx, qr, guestKey),
        };
      }
      return {
        enabled: true,
        provider: account.provider as PaymentProviderKey,
        sandbox: account.isSandbox,
        checks: await this.guestChecks(tx, qr, guestKey),
      };
    });
  }

  async guestStart(
    qr: ResolvedQr,
    input: z.infer<typeof guestPaymentSchema>,
    meta: RequestMeta,
  ): Promise<GuestPaymentStarted> {
    const { tenantId, branchId } = qr;
    const prepared = await this.prisma.withTenant(tenantId, async (tx) => {
      const account = await this.accounts.active(tx, tenantId);
      if (!account) throw new ConflictException('Bu işletme şu an online ödeme almıyor.');
      await tx.$queryRaw`SELECT id FROM checks WHERE id = ${input.checkId}::uuid FOR UPDATE`;

      const dup = await tx.payment.findFirst({
        where: { tenantId, idempotencyKey: input.idempotencyKey },
        select: { id: true, checkId: true, status: true, metadata: true },
      });
      if (dup) {
        const m = metaOf(dup);
        const same = dup.checkId === input.checkId && m.guestKey === input.guestKey;
        if (same && dup.status === 'pending' && m.url && m.kind) {
          return { started: { paymentId: dup.id, kind: m.kind, url: m.url }, created: null };
        }
        throw new ConflictException('Bu ödeme zaten başlatıldı. Sayfayı yenileyip tekrar deneyin.');
      }

      const check = (await this.guestChecks(tx, qr, input.guestKey)).find(
        (c) => c.id === input.checkId,
      );
      if (!check) throw new ConflictException('Bu adisyonda ödenecek tutar kalmadı.');
      if (input.amountMinor > check.remainingMinor) {
        throw new ConflictException(
          'Tutar kalan borçtan fazla. Masadan biri şu anda ödüyor olabilir.',
        );
      }
      const branch = await tx.branch.findUniqueOrThrow({
        where: { id: branchId },
        select: { name: true, addressLine: true, city: true },
      });
      const { id: paymentId } = await tx.payment.create({
        data: {
          tenantId,
          branchId,
          checkId: check.id,
          method: 'online',
          status: 'pending',
          amountMinor: input.amountMinor,
          currency: check.currency,
          provider: account.provider,
          isSandbox: account.isSandbox,
          idempotencyKey: input.idempotencyKey,
          metadata: { guestKey: input.guestKey },
        },
        select: { id: true },
      });
      return { started: null, created: { account, check, branch, paymentId } };
    });
    if (prepared.started) return prepared.started;
    const { account, check, branch, paymentId } = prepared.created;

    const provider = PROVIDERS[account.provider as PaymentProviderKey];
    try {
      const r = await provider.start(this.accounts.credentials(account), account.isSandbox, {
        paymentId,
        amountMinor: input.amountMinor,
        currency: check.currency,
        description: `Adisyon #${check.checkNumber}`,
        // Required by the provider; deliberately not stored by us.
        buyer: { ...input.buyer, ip: cleanIp(meta.ip) },
        address: {
          line: branch.addressLine?.trim() || branch.name,
          city: branch.city?.trim() || 'Türkiye',
        },
        returnUrl: this.accounts.returnUrl(provider.key, paymentId),
      });
      await this.prisma.withTenant(tenantId, async (tx) => {
        await tx.payment.update({
          where: { id: paymentId },
          data: {
            metadata: {
              guestKey: input.guestKey,
              reference: r.reference,
              kind: r.kind,
              url: r.url,
              ...(r.kind === 'form' ? { fields: r.fields } : {}),
            },
          },
        });
        await this.ledger(tx, tenantId, paymentId, 'initiate', 'pending', input.amountMinor);
      });
      return { paymentId, kind: r.kind, url: r.url };
    } catch (err) {
      const known = err instanceof ProviderRefusedError || err instanceof ProviderUnreachableError;
      const detail = known ? err.message.slice(0, 500) : 'Beklenmeyen hata';
      await this.prisma.withTenant(tenantId, async (tx) => {
        await tx.payment.update({
          where: { id: paymentId },
          data: { status: 'failed', failureReason: 'Ödeme sayfası açılamadı.' },
        });
        await this.ledger(tx, tenantId, paymentId, 'initiate', 'failed', input.amountMinor, {
          error: detail,
        });
        await tx.paymentAccount.update({
          where: { id: account.id },
          data: { lastError: detail },
        });
      });
      if (!known) throw err;
      this.logger.warn(`Payment ${paymentId} could not start: ${detail}`);
      // Provider details are for staff; the guest only needs to know what to do.
      throw new UnprocessableEntityException(
        'Ödeme sayfası açılamadı. Lütfen tekrar deneyin ya da kasada ödeyin.',
      );
    }
  }

  async status(paymentId: string): Promise<GuestPaymentStatus> {
    const p = await this.prisma.withSystem((tx) =>
      tx.payment.findFirst({
        where: { id: paymentId, provider: BY_CARD },
        select: {
          id: true,
          status: true,
          amountMinor: true,
          currency: true,
          isSandbox: true,
          metadata: true,
          createdAt: true,
          check: { select: { checkNumber: true } },
          tenant: { select: { name: true } },
        },
      }),
    );
    if (!p) throw new NotFoundException('Ödeme bulunamadı.');
    const m = metaOf(p);
    const fresh = Date.now() - p.createdAt.getTime() < FRAME_MS;
    const open = p.status === 'pending' && fresh && !m.returned;
    const frame = open && m.kind === 'iframe';
    const form = open && m.kind === 'form' && m.url && m.fields;
    return {
      id: p.id,
      status: p.status,
      amountMinor: p.amountMinor,
      currency: p.currency,
      restaurant: p.tenant.name,
      checkNumber: p.check.checkNumber,
      sandbox: p.isSandbox,
      frameUrl: frame ? (m.url ?? null) : null,
      form: form ? { action: m.url!, fields: m.fields! } : null,
      failureReason: p.status === 'failed' ? 'Ödeme tamamlanamadı.' : null,
    };
  }

  // --- results ---------------------------------------------------------------------------

  private async find(paymentId: string) {
    return this.prisma.withSystem(async (tx) => {
      const payment = await tx.payment.findFirst({ where: { id: paymentId, provider: BY_CARD } });
      if (!payment) return null;
      const account = await tx.paymentAccount.findUnique({
        where: {
          tenantId_provider: { tenantId: payment.tenantId, provider: payment.provider! },
        },
      });
      return account ? { payment, account } : null;
    });
  }

  /** Asks the provider for the real outcome and books it. Safe to call any number of times. */
  async check(paymentId: string): Promise<void> {
    const found = await this.find(paymentId);
    if (!found || SETTLED.includes(found.payment.status)) return;
    const { payment, account } = found;
    const result = await PROVIDERS[account.provider as PaymentProviderKey].query(
      this.accounts.credentials(account),
      payment.isSandbox,
      {
        paymentId,
        reference: metaOf(payment).reference ?? null,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
      },
    );
    await this.settle(payment.tenantId, paymentId, result);
  }

  /** iyzico sent the guest's browser back; the page shows whatever the provider confirms. */
  iyzicoReturn(paymentId: string): Promise<string> {
    return this.providerReturn('iyzico', paymentId, {});
  }

  /**
   * A bank or institution posted the guest's browser back to us. A signed result is booked
   * directly; anything else is only a reason to ask the provider.
   */
  async providerReturn(
    provider: PaymentProviderKey,
    paymentId: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    try {
      const found = await this.find(paymentId);
      if (found && found.payment.provider === provider) {
        const { payment, account } = found;
        await this.prisma.withTenant(payment.tenantId, (tx) =>
          tx.payment.update({
            where: { id: paymentId },
            data: { metadata: { ...metaOf(payment), returned: true } as Prisma.InputJsonObject },
          }),
        );
        const adapter = PROVIDERS[provider];
        const signed = adapter.readReturn?.(
          this.accounts.credentials(account),
          payment.isSandbox,
          body,
          { paymentId, amountMinor: payment.amountMinor, currency: payment.currency },
        );
        if (signed) await this.settle(payment.tenantId, paymentId, signed);
        else await this.check(paymentId);
      }
    } catch (e) {
      this.logger.warn(`${provider} return ${paymentId}: ${(e as Error).message}`);
    }
    return this.accounts.resultUrl(paymentId);
  }

  /** A notification is only a hint: the outcome is always re-read from iyzico. */
  async iyzicoWebhook(body: Record<string, unknown>, signature: string | undefined): Promise<void> {
    const id = str(body.paymentConversationId);
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return;
    const found = await this.find(id);
    if (!found || found.payment.provider !== 'iyzico') return;
    const { secretKey } = this.accounts.credentials(found.account);
    if (!iyzicoWebhookValid(secretKey!, body, signature)) {
      this.logger.warn(`iyzico notification for ${id} ignored: bad signature`);
      return;
    }
    await this.check(id);
  }

  /** PayTR notification. Returns false when the hash is wrong. */
  async paytrCallback(body: Record<string, unknown>): Promise<boolean> {
    const oid = str(body.merchant_oid);
    const id = paymentIdFromOid(oid);
    const found = id ? await this.find(id) : null;
    // Not ours (e.g. the same merchant account used elsewhere): nothing to do.
    if (!id || !found || found.payment.provider !== 'paytr') return true;
    if (!paytrCallbackValid(this.accounts.credentials(found.account), body)) return false;
    const status = str(body.status);
    const currency = str(body.currency);
    await this.settle(
      found.payment.tenantId,
      id,
      status === 'success'
        ? {
            state: 'paid',
            providerPaymentId: oid,
            amountMinor: Number(str(body.total_amount)),
            currency: currency === 'TL' || currency === '' ? 'TRY' : currency,
            paymentId: id,
          }
        : { state: 'failed', reason: str(body.failed_reason_msg) || 'PayTR ödemeyi onaylamadı.' },
    );
    return true;
  }

  /** The single place an online payment changes state. */
  private async settle(tenantId: string, paymentId: string, result: ProviderResult): Promise<void> {
    if (result.state === 'pending') return;
    await this.prisma.withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (SETTLED.includes(p.status)) return;
      const name = PROVIDER_NAMES[p.provider as PaymentProviderKey];

      if (result.state === 'failed') {
        if (p.status !== 'pending') return;
        await tx.payment.update({
          where: { id: paymentId },
          data: { status: 'failed', failureReason: result.reason.slice(0, 280) },
        });
        await this.ledger(tx, tenantId, paymentId, 'capture', 'failed', p.amountMinor, {
          reason: result.reason,
        });
        return;
      }

      const matches =
        result.paymentId === paymentId &&
        result.amountMinor === p.amountMinor &&
        result.currency === p.currency;
      if (!matches) {
        const mismatch = 'Kuruluşun bildirdiği tutar uyuşmuyor.';
        if (p.failureReason === mismatch) return; // already reported
        await tx.payment.update({
          where: { id: paymentId },
          data: { status: 'failed', failureReason: mismatch },
        });
        await this.ledger(tx, tenantId, paymentId, 'capture', 'failed', p.amountMinor, {
          reason: 'mismatch',
          reported: Number.isFinite(result.amountMinor) ? result.amountMinor : null,
        });
        await this.notify(
          tx,
          p,
          'payment_failed',
          'Online ödeme doğrulanamadı',
          `${name} farklı bir tutar bildirdi; adisyona işlenmedi. ${name} panelinden inceleyin.`,
        );
        this.logger.error(`Payment ${paymentId}: provider reported a different amount or id`);
        return;
      }

      await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: 'succeeded',
          providerPaymentId: result.providerPaymentId,
          collectedAt: new Date(),
          failureReason: null,
        },
      });
      await this.ledger(
        tx,
        tenantId,
        paymentId,
        'capture',
        'succeeded',
        p.amountMinor,
        undefined,
        result.providerPaymentId,
      );
      await tx.$queryRaw`SELECT id FROM checks WHERE id = ${p.checkId}::uuid FOR UPDATE`;
      const check = await tx.check.findUniqueOrThrow({ where: { id: p.checkId } });
      const open = (OPEN_CHECK as readonly string[]).includes(check.status);
      const paid = check.paidMinor + p.amountMinor;
      await tx.check.update({
        where: { id: check.id },
        data: {
          paidMinor: paid,
          ...(open ? { status: paid >= check.totalMinor ? 'paid' : 'partially_paid' } : {}),
        },
      });
      if (open && paid >= check.totalMinor) {
        await onCheckPaid(tx, tenantId, p.branchId, check.id, null);
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: p.branchId,
        actorType: 'webhook',
        action: 'payment.collected',
        entityType: 'payment',
        entityId: paymentId,
        after: {
          checkId: check.id,
          method: 'online',
          provider: p.provider,
          amountMinor: p.amountMinor,
          isSandbox: p.isSandbox,
        },
      });
      // The guest may pay on the phone while the cashier takes the same money.
      const excess = open ? paid - check.totalMinor : p.amountMinor;
      const warning = excess > 0 ? ` DİKKAT: ${tl(excess)} fazla alındı, iade edin.` : '';
      await this.notify(
        tx,
        p,
        'payment_succeeded',
        `Online ödeme alındı: ${tl(p.amountMinor)}`,
        `Adisyon #${check.checkNumber} (${name}).${warning}`,
      );
      if (check.tableSessionId) await settleSession(tx, tenantId, check.tableSessionId, null);
    });
  }

  /** Resolves payments whose notification never came; expires unfinished ones. */
  async reconcile(olderThanMs = 2 * 60_000): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const rows = await this.prisma.withSystem((tx) =>
        tx.payment.findMany({
          where: {
            status: 'pending',
            provider: BY_CARD,
            createdAt: { lt: new Date(Date.now() - olderThanMs) },
          },
          orderBy: { createdAt: 'asc' },
          take: 100,
          select: { id: true, tenantId: true, createdAt: true },
        }),
      );
      for (const r of rows) {
        const age = Date.now() - r.createdAt.getTime();
        try {
          await this.check(r.id);
          if (age > EXPIRE_MS) {
            await this.settle(r.tenantId, r.id, { state: 'failed', reason: 'Süre doldu.' });
          }
        } catch (err) {
          this.logger.warn(`Payment ${r.id} could not be checked: ${(err as Error).message}`);
          if (age > ABANDON_MS) {
            await this.settle(r.tenantId, r.id, {
              state: 'failed',
              reason: 'Kuruluştan sonuç alınamadı; kuruluş panelinden kontrol edin.',
            });
          }
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  // --- refunds ---------------------------------------------------------------------------

  /**
   * Sends a pending refund to the provider. When the provider cannot be reached the refund
   * stays pending: repeating it blindly could pay the guest twice, so staff check the
   * provider panel and settle it (PosService.resolveRefund).
   */
  async executeRefund(tenantId: string, refundId: string, meta: RequestMeta): Promise<void> {
    const { refund, account } = await this.prisma.withTenant(tenantId, async (tx) => {
      const row = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
        include: { payment: true },
      });
      return {
        refund: row,
        account: await tx.paymentAccount.findUnique({
          where: {
            tenantId_provider: { tenantId, provider: row.payment.provider ?? '' },
          },
        }),
      };
    });
    const p = refund.payment;
    if (refund.status !== 'pending' || !isCardProvider(p.provider)) return;
    if (!account || !p.providerPaymentId) {
      return this.finishRefund(tenantId, refundId, {
        state: 'failed',
        reason: 'Ödeme hesabı bulunamadı.',
      });
    }
    let result: RefundResult;
    try {
      result = await PROVIDERS[p.provider].refund(this.accounts.credentials(account), p.isSandbox, {
        paymentId: p.id,
        providerPaymentId: p.providerPaymentId,
        amountMinor: refund.amountMinor,
        currency: p.currency,
        full: refund.amountMinor === p.amountMinor,
        ip: cleanIp(meta.ip),
        refundId,
      });
    } catch (err) {
      if (!(err instanceof ProviderUnreachableError)) throw err;
      this.logger.error(`Refund ${refundId}: outcome unknown (${err.message})`);
      return;
    }
    await this.finishRefund(tenantId, refundId, result);
  }

  private async finishRefund(
    tenantId: string,
    refundId: string,
    result: RefundResult,
  ): Promise<void> {
    await this.prisma.withTenant(tenantId, async (tx) => {
      const { paymentId } = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
        select: { paymentId: true },
      });
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const refund = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
        include: { payment: true },
      });
      if (refund.status !== 'pending') return;
      if (result.state === 'succeeded') {
        await applyRefund(tx, { tenantId, refundId, reference: result.reference });
      } else {
        await tx.refund.update({ where: { id: refundId }, data: { status: 'failed' } });
        await this.ledger(tx, tenantId, paymentId, 'refund', 'failed', refund.amountMinor, {
          reason: result.reason,
        });
      }
      await this.audit.record(tx, {
        tenantId,
        branchId: refund.payment.branchId,
        actorUserId: refund.requestedById,
        action: result.state === 'succeeded' ? 'payment.refunded' : 'payment.refund_failed',
        entityType: 'payment',
        entityId: paymentId,
        after: {
          refundId,
          amountMinor: refund.amountMinor,
          method: refund.payment.method,
          provider: refund.payment.provider,
          reason: refund.reason,
          ...(result.state === 'failed' ? { error: result.reason } : {}),
        },
      });
    });
    if (result.state === 'failed') {
      throw new UnprocessableEntityException(`İade yapılamadı: ${result.reason}`);
    }
  }

  // --- helpers ---------------------------------------------------------------------------

  private async ledger(
    tx: Tx,
    tenantId: string,
    paymentId: string,
    type: 'initiate' | 'capture' | 'refund',
    status: 'pending' | 'succeeded' | 'failed',
    amountMinor: number,
    response?: Prisma.InputJsonObject,
    providerRef?: string,
  ): Promise<void> {
    await tx.paymentTransaction.create({
      data: { tenantId, paymentId, type, status, amountMinor, response, providerRef },
    });
  }

  /** Everyone who may take payments in that branch. */
  private async notify(
    tx: Tx,
    p: { tenantId: string; branchId: string; checkId: string },
    type: 'payment_succeeded' | 'payment_failed',
    title: string,
    body: string,
  ): Promise<void> {
    const users = await tx.user.findMany({
      where: {
        tenantId: p.tenantId,
        status: 'active',
        deletedAt: null,
        userRoles: {
          some: {
            OR: [{ branchId: null }, { branchId: p.branchId }],
            role: { permissions: { some: { permission: { key: 'payment.collect' } } } },
          },
        },
      },
      select: { id: true },
    });
    await this.notifications.notifyUsers(
      tx,
      users.map((u) => u.id),
      {
        tenantId: p.tenantId,
        branchId: p.branchId,
        type,
        title,
        body,
        data: { href: '/app/pos', checkId: p.checkId },
      },
    );
  }
}
