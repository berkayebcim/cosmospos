import { describe, expect, it } from 'vitest';
import { campaignPrice, isRunning, localClock, type CampaignRule } from './campaign-pricing.js';

const rule = (over: Partial<CampaignRule> = {}): CampaignRule => ({
  id: 'c1',
  name: 'Öğle',
  kind: 'percent',
  percentBps: 2000,
  priceMinor: null,
  productIds: ['p1'],
  categoryIds: [],
  daysOfWeek: [],
  startMinute: null,
  endMinute: null,
  startsOn: null,
  endsOn: null,
  ...over,
});

describe('localClock', () => {
  it('uses the branch time zone', () => {
    // 2026-12-07 is a Monday; 22:30 UTC = 01:30 Tuesday in Istanbul (UTC+3).
    const c = localClock('Europe/Istanbul', new Date('2026-12-07T22:30:00Z'));
    expect(c).toEqual({ date: '2026-12-08', isoDay: 2, minute: 90 });
  });
});

describe('isRunning', () => {
  const mon = (minute: number) => ({ date: '2026-12-07', isoDay: 1, minute });
  it('checks days, hours and dates', () => {
    const lunch = rule({ daysOfWeek: [1, 2, 3, 4, 5], startMinute: 720, endMinute: 900 });
    expect(isRunning(lunch, mon(719))).toBe(false);
    expect(isRunning(lunch, mon(720))).toBe(true);
    expect(isRunning(lunch, mon(900))).toBe(false);
    expect(isRunning(lunch, { date: '2026-12-13', isoDay: 7, minute: 800 })).toBe(false);
    expect(isRunning(rule({ startsOn: '2026-12-08' }), mon(10))).toBe(false);
    expect(isRunning(rule({ endsOn: '2026-12-06' }), mon(10))).toBe(false);
    expect(isRunning(rule({ startsOn: '2026-12-07', endsOn: '2026-12-07' }), mon(10))).toBe(true);
  });

  it('handles windows past midnight on the right weekday', () => {
    const late = rule({ daysOfWeek: [5], startMinute: 22 * 60, endMinute: 2 * 60 }); // Fri 22–02
    expect(isRunning(late, { date: 'x', isoDay: 5, minute: 23 * 60 })).toBe(true);
    expect(isRunning(late, { date: 'x', isoDay: 6, minute: 60 })).toBe(true); // Sat 01:00
    expect(isRunning(late, { date: 'x', isoDay: 6, minute: 23 * 60 })).toBe(false);
    expect(isRunning(late, { date: 'x', isoDay: 5, minute: 60 })).toBe(false); // Fri 01:00
  });
});

describe('campaignPrice', () => {
  const p = { id: 'p1', categoryIds: ['cat'], hasVariants: false };
  it('applies percent and fixed price, picking the lowest and never raising', () => {
    expect(campaignPrice(10000, p, [rule()])).toEqual({
      priceMinor: 8000,
      campaign: { id: 'c1', name: 'Öğle' },
    });
    const fixed = rule({
      id: 'c2',
      name: 'Sabit',
      kind: 'fixed_price',
      percentBps: null,
      priceMinor: 5000,
    });
    expect(campaignPrice(10000, p, [rule(), fixed]).priceMinor).toBe(5000);
    expect(campaignPrice(4000, p, [fixed])).toEqual({ priceMinor: 4000, campaign: null });
  });

  it('matches categories; fixed price skips products with variants', () => {
    const byCat = rule({ productIds: [], categoryIds: ['cat'], percentBps: 1000 });
    expect(campaignPrice(5000, { ...p, id: 'other' }, [byCat]).priceMinor).toBe(4500);
    const fixed = rule({ kind: 'fixed_price', percentBps: null, priceMinor: 100 });
    expect(campaignPrice(5000, { ...p, hasVariants: true }, [fixed]).campaign).toBeNull();
    expect(campaignPrice(5000, { ...p, id: 'x', categoryIds: [] }, [rule()]).campaign).toBeNull();
  });
});
