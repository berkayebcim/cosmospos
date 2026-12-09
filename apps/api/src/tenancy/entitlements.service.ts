import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

export type LimitKey = 'limit.branches' | 'limit.users' | 'limit.tables';

export const MODULE_KEYS = [
  'module.qr_menu',
  'module.orders',
  'module.kitchen',
  'module.waiter',
  'module.pos',
  'module.stock',
  'module.reports',
  'module.integrations',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

const LIMIT_LABELS: Record<LimitKey, string> = {
  'limit.branches': 'şube',
  'limit.users': 'kullanıcı',
  'limit.tables': 'masa',
};

export const MODULE_LABELS: Record<ModuleKey, string> = {
  'module.qr_menu': 'QR menü',
  'module.orders': 'Siparişler',
  'module.kitchen': 'Mutfak ekranı',
  'module.waiter': 'Garson ekranı',
  'module.pos': 'Kasa ve ödemeler',
  'module.stock': 'Stok ve reçeteler',
  'module.reports': 'Raporlar',
  'module.integrations': 'Online sipariş platformları',
};

/** Statuses in which the business may use its plan (past_due = grace period). */
export const USABLE_STATUSES = ['trialing', 'active', 'past_due'] as const;

export interface Entitlements {
  /** False when there is no trialing/active/past_due subscription. */
  usable: boolean;
  status: string | null;
  planCode: string | null;
  planName: string | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  modules: ModuleKey[];
  limits: Record<LimitKey, number | null>;
}

const CACHE_MS = 30_000;

/**
 * Plan entitlements: plan_features of the tenant's current subscription,
 * overridden per tenant by subscriptions.feature_overrides. Cached briefly per
 * tenant; every write that changes a subscription calls invalidate().
 */
@Injectable()
export class EntitlementsService {
  private readonly cache = new Map<string, { at: number; value: Entitlements }>();

  constructor(private readonly prisma: PrismaService) {}

  invalidate(tenantId?: string): void {
    if (tenantId) this.cache.delete(tenantId);
    else this.cache.clear();
  }

  /** Reads inside the caller's transaction (no cache): used where a limit is enforced. */
  async resolve(tx: Tx, tenantId: string): Promise<Entitlements> {
    const sub = await tx.subscription.findFirst({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true,
        featureOverrides: true,
        trialEndsAt: true,
        currentPeriodEnd: true,
        cancelAtPeriodEnd: true,
        plan: {
          select: {
            code: true,
            name: true,
            features: { select: { key: true, enabled: true, limitValue: true } },
          },
        },
      },
    });
    const usable = !!sub && (USABLE_STATUSES as readonly string[]).includes(sub.status);
    const overrides = (sub?.featureOverrides ?? {}) as Record<string, unknown>;
    const feature = (key: string) => sub?.plan.features.find((f) => f.key === key);
    const enabled = (key: string) =>
      key in overrides ? overrides[key] !== false && overrides[key] !== 0 : !!feature(key)?.enabled;
    const limitOf = (key: LimitKey): number | null => {
      if (key in overrides) {
        const v = overrides[key];
        return typeof v === 'number' ? v : null;
      }
      const f = feature(key);
      if (!f || !f.enabled) return 0;
      return f.limitValue;
    };
    return {
      usable,
      status: sub?.status ?? null,
      planCode: sub?.plan.code ?? null,
      planName: sub?.plan.name ?? null,
      trialEndsAt: sub?.trialEndsAt ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: sub?.cancelAtPeriodEnd ?? false,
      modules: usable ? MODULE_KEYS.filter(enabled) : [],
      limits: {
        'limit.branches': limitOf('limit.branches'),
        'limit.users': limitOf('limit.users'),
        'limit.tables': limitOf('limit.tables'),
      },
    };
  }

  /** Cached snapshot for request-level checks (module guard, /auth/me). */
  async get(tenantId: string): Promise<Entitlements> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = await this.prisma.withTenant(tenantId, (tx) => this.resolve(tx, tenantId));
    this.cache.set(tenantId, { at: Date.now(), value });
    return value;
  }

  async assertModule(tenantId: string, key: ModuleKey): Promise<void> {
    const e = await this.get(tenantId);
    if (!e.usable) {
      throw new ForbiddenException({
        message: 'Aboneliğiniz aktif değil. Devam etmek için aboneliğinizi yenileyin.',
        details: { code: 'subscription_required' },
      });
    }
    if (!e.modules.includes(key)) {
      throw new ForbiddenException({
        message: `${MODULE_LABELS[key]} paketinizde yok. Paketinizi yükselterek kullanabilirsiniz.`,
        details: { code: 'module_not_in_plan', module: key },
      });
    }
  }

  /** Returns the limit (null = unlimited). Throws when there is no usable subscription. */
  async limit(tx: Tx, tenantId: string, key: LimitKey): Promise<number | null> {
    const e = await this.resolve(tx, tenantId);
    if (!e.usable) {
      throw new ForbiddenException({
        message: 'Aktif bir abonelik bulunamadı.',
        details: { code: 'subscription_required' },
      });
    }
    return e.limits[key];
  }

  async assertWithinLimit(tx: Tx, tenantId: string, key: LimitKey, current: number): Promise<void> {
    const limit = await this.limit(tx, tenantId, key);
    if (limit !== null && current >= limit) {
      throw new ForbiddenException({
        message: `Paketinizin ${LIMIT_LABELS[key]} limitine ulaşıldı (${limit}). Daha fazlası için paketinizi yükseltin.`,
        details: { code: 'plan_limit_reached', key, limit },
      });
    }
  }
}
