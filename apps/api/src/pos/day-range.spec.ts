import { describe, expect, it } from 'vitest';
import { dayRange, localDay } from './day-range.js';

describe('dayRange', () => {
  it('maps a Turkish business day (UTC+3, no DST) to UTC', () => {
    const { start, end } = dayRange('2026-12-09', 'Europe/Istanbul');
    expect(start.toISOString()).toBe('2026-12-08T21:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-09T21:00:00.000Z');
  });

  it('handles daylight saving days (23 and 25 hour days)', () => {
    const spring = dayRange('2026-03-29', 'Europe/Berlin');
    expect(spring.start.toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(23);
    const autumn = dayRange('2026-10-25', 'Europe/Berlin');
    expect((autumn.end.getTime() - autumn.start.getTime()) / 3_600_000).toBe(25);
  });

  it('crosses month and year ends', () => {
    expect(dayRange('2026-12-31', 'UTC').end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('localDay', () => {
  it('is already the new day in Türkiye between 00:00 and 03:00 local time', () => {
    const at = new Date('2026-12-09T21:01:00Z');
    expect(localDay('Europe/Istanbul', at)).toBe('2026-12-10');
    expect(localDay('UTC', at)).toBe('2026-12-09');
  });
});
