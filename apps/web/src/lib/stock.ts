import type { StockLevel, StockMovementType, StockUnit } from '@cosmospos/types';

export const UNIT_LABELS: Record<StockUnit, string> = {
  g: 'gram',
  kg: 'kg',
  ml: 'ml',
  l: 'litre',
  piece: 'adet',
};

export const UNIT_SHORT: Record<StockUnit, string> = {
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'L',
  piece: 'adet',
};

export const LEVEL_LABELS: Record<StockLevel, string> = {
  ok: 'Yeterli',
  low: 'Azaldı',
  out: 'Tükendi',
};
export const LEVEL_TONES = { ok: 'success', low: 'warning', out: 'danger' } as const;

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  purchase_in: 'Tedarik girişi',
  sale_out: 'Satış',
  sale_reversal: 'Satış iptali',
  waste: 'Fire',
  count_adjustment: 'Sayım farkı',
  transfer_in: 'Transfer girişi',
  transfer_out: 'Transfer çıkışı',
  manual_adjustment: 'Düzeltme',
};

export const DEDUCTION_LABELS = {
  on_accept: 'sipariş onaylanınca',
  on_ready: 'mutfakta hazır olunca',
  on_payment: 'ödeme alınınca',
  manual: 'otomatik düşülmez',
} as const;

export function formatQty(q: number, unit: StockUnit): string {
  return `${q.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${UNIT_SHORT[unit]}`;
}

/** "1,5" / "1.5" / "0,150" → number (3 decimals); null when empty or invalid. */
export function parseQty(raw: string, allowNegative = false): number | null {
  const s = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return null;
  const re = allowNegative ? /^-?\d+(\.\d{1,3})?$/ : /^\d+(\.\d{1,3})?$/;
  if (!re.test(s)) return null;
  return Number(s);
}

export function qtyToInput(q: number): string {
  return String(q).replace('.', ',');
}
