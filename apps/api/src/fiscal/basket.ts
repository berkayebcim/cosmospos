import type { FiscalBasket, FiscalBasketLine, FiscalBasketPayment } from '@cosmospos/types';

export interface BasketCheck {
  checkNumber: number;
  currency: string;
  status: string;
  totalMinor: number;
  paidMinor: number;
  discountMinor: number;
  serviceChargeMinor: number;
  refundedMinor: number;
  lines: { name: string; quantity: number; amountMinor: number; taxRateBps: number }[];
  payments: { method: string; status: string; amountMinor: number; refundedMinor: number }[];
}

/** Why a check cannot be printed as it is; shown to the cashier as is. */
export class BasketError extends Error {}

const PAYMENT_TYPE: Record<string, FiscalBasketPayment['type']> = {
  cash: 'cash',
  card_manual: 'card',
  online: 'other',
  other: 'other',
};

const pct = (bps: number) => `%${(bps / 100).toLocaleString('tr-TR')}`;

/**
 * Turns a fully paid check into the receipt a cash register prints. Amounts are
 * tax-inclusive. A line whose amount does not divide by its quantity is split
 * (e.g. 3 × 333,33 = 1.000 → 2 × 333,33 + 1 × 333,34) so that what the device
 * adds up equals the check to the kuruş. Throws BasketError otherwise.
 */
export function buildBasket(check: BasketCheck, departments: Record<string, number>): FiscalBasket {
  if (check.status !== 'paid' && check.status !== 'closed') {
    throw new BasketError('Mali fiş yalnızca tamamı ödenmiş adisyon için basılır.');
  }
  if (check.refundedMinor > 0) {
    throw new BasketError('İade yapılmış adisyon yazar kasaya gönderilemez.');
  }
  if (check.serviceChargeMinor > 0) {
    // Its KDV treatment is a tax decision the restaurant has to make first.
    throw new BasketError('Servis ücreti olan adisyon için yazar kasa desteği henüz yok.');
  }

  const lines: FiscalBasketLine[] = [];
  for (const l of check.lines) {
    if (l.quantity <= 0 || l.amountMinor < 0) continue;
    if (l.amountMinor === 0) continue; // complimentary item: nothing to print
    const department = departments[String(l.taxRateBps)];
    if (!department) {
      throw new BasketError(
        `Cihazda ${pct(l.taxRateBps)} KDV için departman tanımlı değil (${l.name}).`,
      );
    }
    const unit = Math.floor(l.amountMinor / l.quantity);
    const rest = l.amountMinor - unit * l.quantity; // 0 ≤ rest < quantity
    const push = (quantity: number, unitPriceMinor: number) =>
      lines.push({
        name: l.name,
        quantity,
        unitPriceMinor,
        amountMinor: quantity * unitPriceMinor,
        taxRateBps: l.taxRateBps,
        department,
      });
    if (rest === 0) push(l.quantity, unit);
    else {
      if (l.quantity - rest > 0 && unit > 0) push(l.quantity - rest, unit);
      push(rest, unit + 1);
    }
  }
  if (lines.length === 0) throw new BasketError('Adisyonda basılacak ürün yok.');

  const gross = lines.reduce((s, l) => s + l.amountMinor, 0);
  const total = gross - check.discountMinor;
  if (total !== check.totalMinor || total <= 0) {
    throw new BasketError('Adisyon toplamı satırlarla tutmuyor; yazar kasaya gönderilemez.');
  }

  const byType = new Map<FiscalBasketPayment['type'], number>();
  for (const p of check.payments) {
    if (p.status !== 'succeeded' && p.status !== 'partially_refunded') continue;
    const type = PAYMENT_TYPE[p.method] ?? 'other';
    byType.set(type, (byType.get(type) ?? 0) + p.amountMinor - p.refundedMinor);
  }
  const payments = (['cash', 'card', 'other'] as const)
    .filter((t) => (byType.get(t) ?? 0) > 0)
    .map((type) => ({ type, amountMinor: byType.get(type)! }));
  const paid = payments.reduce((s, p) => s + p.amountMinor, 0);
  if (paid !== total) {
    throw new BasketError('Ödemeler adisyon toplamını tutmuyor; yazar kasaya gönderilemez.');
  }

  return {
    version: 1,
    currency: check.currency,
    checkNumber: check.checkNumber,
    lines,
    discountMinor: check.discountMinor,
    totalMinor: total,
    payments,
  };
}
