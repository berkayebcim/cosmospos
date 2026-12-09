import type { PublicMenu } from '@cosmospos/types';
import { describe, expect, it } from 'vitest';
import { menuUnitMinor } from './cart';

const products = [
  {
    id: 'p',
    priceMinor: 8000,
    variants: [{ id: 'v', priceMinor: 9000 }],
    modifierGroups: [{ modifiers: [{ id: 'm', priceDeltaMinor: 500 }] }],
  },
] as unknown as PublicMenu['products'];

describe('menuUnitMinor', () => {
  it('follows the current menu price with variant and extras', () => {
    expect(menuUnitMinor({ productId: 'p', variantId: null, modifierIds: [] }, products)).toBe(
      8000,
    );
    expect(menuUnitMinor({ productId: 'p', variantId: 'v', modifierIds: ['m'] }, products)).toBe(
      9500,
    );
    expect(menuUnitMinor({ productId: 'p', variantId: 'x', modifierIds: [] }, products)).toBeNull();
    expect(
      menuUnitMinor({ productId: 'x', variantId: null, modifierIds: [] }, products),
    ).toBeNull();
  });
});
