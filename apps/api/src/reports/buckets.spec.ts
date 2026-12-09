import { describe, expect, it } from 'vitest';
import { bucketStart, bucketStarts } from './buckets.js';

describe('report buckets', () => {
  it('finds the Monday of a week and the first of a month', () => {
    expect(bucketStart('2026-12-09', 'week')).toBe('2026-12-07'); // Wednesday → Monday
    expect(bucketStart('2026-12-13', 'week')).toBe('2026-12-07'); // Sunday belongs to the same week
    expect(bucketStart('2026-12-09', 'month')).toBe('2026-12-01');
    expect(bucketStart('2026-12-09', 'day')).toBe('2026-12-09');
  });

  it('lists every bucket including empty ones, across year ends', () => {
    expect(bucketStarts('2026-12-30', '2027-01-02', 'day')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(bucketStarts('2026-11-15', '2027-01-10', 'month')).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
    ]);
    expect(bucketStarts('2026-12-01', '2026-12-20', 'week')).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
  });
});
