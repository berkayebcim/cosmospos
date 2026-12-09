/** Amounts are integer minor units (kuruş) everywhere; these helpers only format/parse for inputs. */

export function formatMoney(minor: number, currency = 'TRY'): string {
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency }).format(minor / 100);
}

/** Value for a price input: 24550 → "245,50". */
export function minorToInput(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '';
  const whole = Math.trunc(minor / 100);
  const frac = minor % 100;
  return frac === 0 ? String(whole) : `${whole},${String(frac).padStart(2, '0')}`;
}

/** "245", "245,5", "1.245,50", "12.30" → minor units; null when empty or invalid. */
export function inputToMinor(raw: string): number | null {
  let s = raw.trim().replace(/\s|₺/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [int, frac = ''] = s.split('.');
  return Number(int) * 100 + Number(frac.padEnd(2, '0'));
}

export function formatPercentBps(bps: number): string {
  return `%${(bps / 100).toLocaleString('tr-TR')}`;
}
