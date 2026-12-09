import { describe, expect, it } from 'vitest';
import { formatPercentBps, inputToMinor, minorToInput } from './money';

describe('money helpers', () => {
  it('parses Turkish and dotted inputs to minor units', () => {
    expect(inputToMinor('245')).toBe(24500);
    expect(inputToMinor('245,5')).toBe(24550);
    expect(inputToMinor('1.245,50')).toBe(124550);
    expect(inputToMinor('12.30')).toBe(1230);
    expect(inputToMinor('')).toBeNull();
    expect(inputToMinor('-4')).toBeNull();
    expect(inputToMinor('1,234')).toBeNull();
  });

  it('formats minor units for inputs and percentages', () => {
    expect(minorToInput(24500)).toBe('245');
    expect(minorToInput(24550)).toBe('245,50');
    expect(minorToInput(null)).toBe('');
    expect(formatPercentBps(1000)).toBe('%10');
    expect(formatPercentBps(150)).toBe('%1,5');
  });
});
