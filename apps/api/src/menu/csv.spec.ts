import { describe, expect, it } from 'vitest';
import { formatMinorDecimal, parseCsv, parseDecimalToMinor, toCsv } from './csv.js';

describe('csv', () => {
  it('round-trips quotes, separators and new lines', () => {
    const rows = [
      ['ad', 'aciklama'],
      ['Sezar; Salata', 'Satır 1\n"özel" sos'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('detects comma separated files and skips blank lines', () => {
    expect(parseCsv('a,b\r\n1,"2,5"\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2,5'],
    ]);
  });

  it('neutralises formula injection on export', () => {
    expect(toCsv([['=HYPERLINK("x")', '-5', 'ok']])).toContain(`"'=HYPERLINK(""x"")";'-5;ok`);
  });

  it('rejects an unterminated quote', () => {
    expect(() => parseCsv('a;"b')).toThrow();
  });

  it('parses Turkish and dotted decimal prices', () => {
    expect(parseDecimalToMinor('245')).toBe(24500);
    expect(parseDecimalToMinor('245,5')).toBe(24550);
    expect(parseDecimalToMinor('1.245,50 ₺')).toBe(124550);
    expect(parseDecimalToMinor('12.30')).toBe(1230);
    expect(parseDecimalToMinor('-3')).toBeNull();
    expect(parseDecimalToMinor('1,234')).toBeNull();
    expect(formatMinorDecimal(124550)).toBe('1245,50');
  });
});
