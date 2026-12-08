import { describe, expect, it } from 'vitest';
import { addDays, weekStart, zonedDate, zonedTime, zonedToUtc } from './tz';

describe('branch time zone helpers', () => {
  it('converts Istanbul wall time to UTC (UTC+3, no DST)', () => {
    expect(zonedToUtc('2026-12-09', '09:00', 'Europe/Istanbul').toISOString()).toBe(
      '2026-12-09T06:00:00.000Z',
    );
  });

  it('handles DST zones on both sides of the change', () => {
    expect(zonedToUtc('2026-01-15', '09:00', 'Europe/Berlin').toISOString()).toBe(
      '2026-01-15T08:00:00.000Z',
    );
    expect(zonedToUtc('2026-07-15', '09:00', 'Europe/Berlin').toISOString()).toBe(
      '2026-07-15T07:00:00.000Z',
    );
  });

  it('round-trips date and time in the branch zone', () => {
    const d = zonedToUtc('2026-12-31', '23:30', 'Europe/Istanbul');
    expect(zonedDate(d, 'Europe/Istanbul')).toBe('2026-12-31');
    expect(zonedTime(d, 'Europe/Istanbul')).toBe('23:30');
    expect(zonedDate(d, 'UTC')).toBe('2026-12-31');
  });

  it('finds Monday and crosses month and year boundaries', () => {
    expect(weekStart('2026-12-09')).toBe('2026-12-07'); // Wednesday → Monday
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday belongs to the same week
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
  });
});
