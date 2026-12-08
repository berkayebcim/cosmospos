import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Tx } from '../prisma/prisma.service.js';

export type LimitKey = 'limit.branches' | 'limit.users';

const LIMIT_LABELS: Record<LimitKey, string> = {
  'limit.branches': 'şube',
  'limit.users': 'kullanıcı',
};

/**
 * Plan entitlements: plan_features of the tenant's current subscription,
 * overridden per tenant by subscriptions.feature_overrides.
 */
@Injectable()
export class EntitlementsService {
  /** Returns the limit (null = unlimited). Throws when there is no usable subscription. */
  async limit(tx: Tx, tenantId: string, key: LimitKey): Promise<number | null> {
    const subscription = await tx.subscription.findFirst({
      where: { tenantId, status: { in: ['trialing', 'active', 'past_due'] } },
      orderBy: { createdAt: 'desc' },
      select: {
        featureOverrides: true,
        plan: {
          select: { features: { where: { key }, select: { enabled: true, limitValue: true } } },
        },
      },
    });
    if (!subscription) {
      throw new ForbiddenException({
        message: 'Aktif bir abonelik bulunamadı.',
        details: { code: 'subscription_required' },
      });
    }
    const overrides = (subscription.featureOverrides ?? {}) as Record<string, unknown>;
    if (key in overrides) {
      const value = overrides[key];
      return typeof value === 'number' ? value : null;
    }
    const feature = subscription.plan.features[0];
    if (!feature || !feature.enabled) return 0;
    return feature.limitValue;
  }

  async assertWithinLimit(tx: Tx, tenantId: string, key: LimitKey, current: number): Promise<void> {
    const limit = await this.limit(tx, tenantId, key);
    if (limit !== null && current >= limit) {
      throw new ForbiddenException({
        message: `Paketinizin ${LIMIT_LABELS[key]} limitine ulaşıldı (${limit}). Paketi yükseltmek için yöneticinizle iletişime geçin.`,
        details: { code: 'plan_limit_reached', key, limit },
      });
    }
  }
}
