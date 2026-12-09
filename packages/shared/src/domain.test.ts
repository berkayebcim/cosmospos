import { ORDER_STATUSES } from '@cosmospos/types';
import { describe, expect, it } from 'vitest';
import {
  canTransitionOrder,
  ORDER_STATUS_TRANSITIONS,
  TERMINAL_ORDER_STATUSES,
} from './order-status';
import { PERMISSIONS, SYSTEM_ROLES } from './permissions';

describe('order status machine', () => {
  it('defines transitions for every status', () => {
    for (const s of ORDER_STATUSES) expect(ORDER_STATUS_TRANSITIONS[s]).toBeDefined();
  });

  it('enforces the two-step service flow', () => {
    expect(canTransitionOrder('ready', 'served')).toBe(false);
    expect(canTransitionOrder('ready', 'picked_up')).toBe(true);
    expect(canTransitionOrder('picked_up', 'served')).toBe(true);
  });

  it('terminal statuses have no outgoing transitions', () => {
    for (const s of TERMINAL_ORDER_STATUSES) expect(ORDER_STATUS_TRANSITIONS[s]).toHaveLength(0);
  });

  it('served orders cannot be cancelled (must be refunded instead)', () => {
    expect(canTransitionOrder('served', 'cancelled')).toBe(false);
  });
});

describe('permission catalog', () => {
  it('has unique keys', () => {
    const keys = PERMISSIONS.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('roles only reference known permissions and respect scope', () => {
    const byKey = new Map(PERMISSIONS.map((x) => [x.key, x] as const));
    for (const role of SYSTEM_ROLES) {
      for (const key of role.permissions) {
        const def = byKey.get(key);
        expect(def, `${role.key} -> ${key}`).toBeDefined();
        expect(def?.scope).toBe(role.scope);
      }
    }
  });

  it('only owner/manager/branch_manager can refund', () => {
    const refunders = SYSTEM_ROLES.filter((r) => r.permissions.includes('payment.refund')).map(
      (r) => r.key,
    );
    expect(refunders.sort()).toEqual(['branch_manager', 'manager', 'owner']);
  });
});
