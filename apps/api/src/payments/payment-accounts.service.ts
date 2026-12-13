import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { z } from 'zod';
import type { PaymentProviderKey, PaymentSettingsView } from '@cosmospos/types';
import type { paymentAccountSaveSchema } from '@cosmospos/validation';
import { AuditService } from '../audit/audit.service.js';
import { assertCan, tenantOf, type AuthContext } from '../auth/auth-context.js';
import type { RequestMeta } from '../common/request-meta.js';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { PaymentAccount } from '../generated/prisma/client.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { EncryptionService } from '../security/encryption.service.js';
import { EntitlementsService } from '../tenancy/entitlements.service.js';
import { garanti } from './garanti.js';
import { iyzico } from './iyzico.js';
import { paytr } from './paytr.js';
import { sipay } from './sipay.js';
import {
  ProviderRefusedError,
  ProviderUnreachableError,
  type PaymentProvider,
} from './providers.js';

export const PROVIDERS: Record<PaymentProviderKey, PaymentProvider> = {
  iyzico,
  paytr,
  sipay,
  garanti,
};
export const PROVIDER_NAMES: Record<PaymentProviderKey, string> = {
  iyzico: 'iyzico',
  paytr: 'PayTR',
  sipay: 'Sipay',
  garanti: 'Garanti BBVA',
};
/** Providers that send the guest's browser back to our API with the result. */
export const RETURN_PROVIDERS = ['iyzico', 'sipay', 'garanti'] as const;

export const cleanIp = (ip: string | null) => (ip ?? '127.0.0.1').replace(/^::ffff:/, '');

/** The restaurant's own merchant accounts: keys, connection test, switching on and off. */
@Injectable()
export class PaymentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: EncryptionService,
    private readonly entitlements: EntitlementsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private get apiBase(): string {
    return `${this.env.API_PUBLIC_URL.replace(/\/$/, '')}/${this.env.API_GLOBAL_PREFIX}`;
  }
  private get publicUrlReady(): boolean {
    return this.env.API_PUBLIC_URL.startsWith('https://');
  }

  /** Web page showing the outcome of a payment. */
  resultUrl(paymentId: string): string {
    return `${this.env.APP_PUBLIC_URL.replace(/\/$/, '')}/odeme/${paymentId}`;
  }
  /** Where the provider sends the guest's browser after paying. */
  returnUrl(provider: PaymentProviderKey, paymentId: string): string {
    return (RETURN_PROVIDERS as readonly string[]).includes(provider)
      ? `${this.apiBase}/public/payments/${provider}/return/${paymentId}`
      : this.resultUrl(paymentId);
  }

  private aad = (accountId: string) => `payment-account:${accountId}`;
  credentials(a: PaymentAccount): Record<string, string> {
    const plain = this.crypto.decrypt(a.encryptedCredentials, this.aad(a.id));
    return JSON.parse(plain) as Record<string, string>;
  }

  /** The account guests pay with, or null when online payment is not available. */
  async active(tx: Tx, tenantId: string): Promise<PaymentAccount | null> {
    const account = await tx.paymentAccount.findFirst({ where: { tenantId, status: 'active' } });
    if (!account) return null;
    const ent = await this.entitlements.resolve(tx, tenantId);
    if (!ent.usable || !ent.modules.includes('module.pos')) return null;
    if (account.isSandbox) {
      const t = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { isDemo: true },
      });
      // Test money must never look like real income.
      if (!t.isDemo) return null;
    }
    return account;
  }

  async settings(auth: AuthContext): Promise<PaymentSettingsView> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { isDemo: true },
      });
      const accounts = await tx.paymentAccount.findMany({
        where: { tenantId },
        orderBy: { provider: 'asc' },
      });
      return {
        accounts: accounts.map((a) => ({
          provider: a.provider as PaymentProviderKey,
          status: a.status,
          isSandbox: a.isSandbox,
          lastError: a.lastError,
          lastTestedAt: a.lastTestedAt?.toISOString() ?? null,
          updatedAt: a.updatedAt.toISOString(),
        })),
        notificationUrls: {
          iyzico: `${this.apiBase}/public/payments/iyzico/webhook`,
          paytr: `${this.apiBase}/public/payments/paytr/callback`,
        },
        publicUrlReady: this.publicUrlReady,
        isDemo: tenant.isDemo,
      };
    });
  }

  /** New keys always need a new test before guests can pay with them. */
  async save(
    auth: AuthContext,
    input: z.infer<typeof paymentAccountSaveSchema>,
    meta: RequestMeta,
  ): Promise<PaymentSettingsView> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const account = await tx.paymentAccount.upsert({
        where: { tenantId_provider: { tenantId, provider: input.provider } },
        create: {
          tenantId,
          provider: input.provider,
          // Replaced below once the id (bound into the ciphertext) is known.
          encryptedCredentials: new Uint8Array(1),
          createdById: auth.userId,
        },
        update: {},
      });
      await tx.paymentAccount.update({
        where: { id: account.id },
        data: {
          isSandbox: input.isSandbox,
          status: 'pending',
          lastError: null,
          lastTestedAt: null,
          encryptedCredentials: this.crypto.encrypt(
            JSON.stringify(input.credentials),
            this.aad(account.id),
          ),
        },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: 'payment_account.keys_saved',
        entityType: 'payment_account',
        entityId: account.id,
        after: { provider: input.provider, isSandbox: input.isSandbox },
        meta,
      });
    });
    return this.settings(auth);
  }

  /** Opens (and abandons) a 1 TL payment page: proves the keys without charging anyone. */
  async test(
    auth: AuthContext,
    provider: PaymentProviderKey,
    meta: RequestMeta,
  ): Promise<{ ok: boolean; message: string }> {
    assertCan(auth, 'tenant.settings.manage');
    const tenantId = tenantOf(auth);
    const account = await this.prisma.withTenant(tenantId, (tx) =>
      tx.paymentAccount.findUnique({ where: { tenantId_provider: { tenantId, provider } } }),
    );
    if (!account) throw new NotFoundException('Önce mağaza anahtarlarını kaydedin.');
    let error: string | null = null;
    try {
      const paymentId = randomUUID();
      const adapter = PROVIDERS[provider];
      const verify = adapter.verify?.bind(adapter) ?? adapter.start.bind(adapter);
      await verify(this.credentials(account), account.isSandbox, {
        paymentId,
        amountMinor: 100,
        currency: 'TRY',
        description: 'Bağlantı testi',
        buyer: {
          name: 'Test Kullanıcı',
          email: 'test@example.com',
          phone: '5555555555',
          ip: cleanIp(meta.ip),
        },
        address: { line: 'Bağlantı testi', city: 'İstanbul' },
        returnUrl: this.returnUrl(provider, paymentId),
      });
    } catch (err) {
      if (!(err instanceof ProviderRefusedError || err instanceof ProviderUnreachableError)) {
        throw err;
      }
      error = err.message.slice(0, 500);
    }
    await this.prisma.withTenant(tenantId, (tx) =>
      tx.paymentAccount.update({
        where: { id: account.id },
        data: { lastTestedAt: new Date(), lastError: error },
      }),
    );
    return {
      ok: error === null,
      message: error ?? `${PROVIDER_NAMES[provider]} bağlantısı çalışıyor; ücret alınmadı.`,
    };
  }

  async setStatus(
    auth: AuthContext,
    provider: PaymentProviderKey,
    status: 'active' | 'disabled',
    meta: RequestMeta,
  ): Promise<PaymentSettingsView> {
    const s = await this.settings(auth);
    const tenantId = tenantOf(auth);
    const account = s.accounts.find((a) => a.provider === provider);
    if (!account) throw new NotFoundException('Önce mağaza anahtarlarını kaydedin.');
    if (status === 'active') {
      if (account.isSandbox && !s.isDemo) {
        throw new ConflictException(
          'Test anahtarlarıyla gerçek müşteriden ödeme alınamaz. Canlı anahtarları girin.',
        );
      }
      if (!account.isSandbox && !this.publicUrlReady) {
        throw new ConflictException(
          'Sunucunun HTTPS adresi tanımlı değil; ödeme kuruluşu sonucu iletemez.',
        );
      }
      const test = await this.test(auth, provider, meta);
      if (!test.ok) throw new UnprocessableEntityException(test.message);
    }
    await this.prisma.withTenant(tenantId, async (tx) => {
      if (status === 'active') {
        await tx.paymentAccount.updateMany({
          where: { tenantId, provider: { not: provider }, status: 'active' },
          data: { status: 'disabled' },
        });
      }
      await tx.paymentAccount.update({
        where: { tenantId_provider: { tenantId, provider } },
        data: { status },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: status === 'active' ? 'payment_account.activated' : 'payment_account.disabled',
        entityType: 'payment_account',
        after: { provider, status },
        meta,
      });
    });
    return this.settings(auth);
  }
}
