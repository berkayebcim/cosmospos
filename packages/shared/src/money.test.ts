import { describe, expect, it } from 'vitest';
import {
  allocate,
  calculateLine,
  MoneyError,
  parseMajorToMinor,
  splitEvenly,
  taxFromInclusive,
  taxOnNet,
} from './money';

describe('parseMajorToMinor', () => {
  it('parses decimal strings without floating point drift', () => {
    expect(parseMajorToMinor('12')).toBe(1200);
    expect(parseMajorToMinor('12.5')).toBe(1250);
    expect(parseMajorToMinor('0.10')).toBe(10);
    expect(parseMajorToMinor('1000,99')).toBe(100099);
    expect(parseMajorToMinor('-3.07')).toBe(-307);
  });

  it('rejects invalid input', () => {
    expect(() => parseMajorToMinor('abc')).toThrow(MoneyError);
    expect(() => parseMajorToMinor('1.234')).toThrow(MoneyError);
    expect(() => parseMajorToMinor('')).toThrow(MoneyError);
  });
});

describe('tax', () => {
  it('extracts KDV from a tax-inclusive price', () => {
    // 110.00 TL incl. 10% KDV => 10.00 TL tax
    expect(taxFromInclusive(11000, 1000)).toBe(1000);
    // 120.00 TL incl. 20% KDV => 20.00 TL tax
    expect(taxFromInclusive(12000, 2000)).toBe(2000);
    expect(taxFromInclusive(0, 1000)).toBe(0);
  });

  it('computes tax on net', () => {
    expect(taxOnNet(10000, 1000)).toBe(1000);
    expect(taxOnNet(999, 1000)).toBe(100);
  });

  it('rejects invalid rates and non-integer amounts', () => {
    expect(() => taxFromInclusive(100, -1)).toThrow(MoneyError);
    expect(() => taxFromInclusive(100, 10001)).toThrow(MoneyError);
    expect(() => taxFromInclusive(10.5, 1000)).toThrow(MoneyError);
  });
});

describe('calculateLine', () => {
  it('computes gross, tax and net for a line with modifiers', () => {
    const line = calculateLine({
      unitPriceMinor: 32000,
      modifiersPerUnitMinor: 3000,
      quantity: 2,
      taxRateBps: 1000,
    });
    expect(line.grossMinor).toBe(70000);
    expect(line.taxMinor + line.netMinor).toBe(70000);
    expect(line.taxMinor).toBe(6364);
  });

  it('rejects non-positive quantities', () => {
    expect(() => calculateLine({ unitPriceMinor: 100, quantity: 0, taxRateBps: 0 })).toThrow();
  });
});

describe('allocate / splitEvenly', () => {
  it('never loses a kuruş', () => {
    expect(splitEvenly(100000, 3)).toEqual([33334, 33333, 33333]);
    const parts = allocate(100, [1, 1, 1, 1, 1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('splits proportionally (300 cash / 400 card / 300 online example)', () => {
    expect(allocate(100000, [3, 4, 3])).toEqual([30000, 40000, 30000]);
  });

  it('handles negative totals (refunds)', () => {
    const parts = allocate(-1001, [1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(-1001);
  });

  it('rejects invalid weights', () => {
    expect(() => allocate(100, [])).toThrow(MoneyError);
    expect(() => allocate(100, [0, 0])).toThrow(MoneyError);
    expect(() => allocate(100, [-1, 2])).toThrow(MoneyError);
  });
});
