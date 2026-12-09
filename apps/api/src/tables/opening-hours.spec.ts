import { describe, expect, it } from 'vitest';
import { isOpenNow } from './opening-hours.js';

// 2026-12-09 is a Wednesday; Istanbul is UTC+3.
const at = (isoLocal: string) => new Date(`${isoLocal}+03:00`);
const tz = 'Europe/Istanbul';

describe('isOpenNow', () => {
  const hours = {
    wed: [
      { open: '09:00', close: '15:00' },
      { open: '18:00', close: '02:00' },
    ],
  };

  it('is unknown without configured hours', () => {
    expect(isOpenNow({}, tz, at('2026-12-09T12:00:00'))).toBeNull();
  });

  it('handles split shifts in the branch time zone', () => {
    expect(isOpenNow(hours, tz, at('2026-12-09T10:00:00'))).toBe(true);
    expect(isOpenNow(hours, tz, at('2026-12-09T16:00:00'))).toBe(false);
    expect(isOpenNow(hours, tz, at('2026-12-09T20:00:00'))).toBe(true);
  });

  it('carries a past-midnight close into the next day', () => {
    expect(isOpenNow(hours, tz, at('2026-12-10T01:30:00'))).toBe(true);
    expect(isOpenNow(hours, tz, at('2026-12-10T02:30:00'))).toBe(false);
  });
});
