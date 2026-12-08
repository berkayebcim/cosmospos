/**
 * Money helpers. All amounts are INTEGER minor units (kuruş for TRY).
 * Floating point is never used to store or accumulate money.
 * Tax rates are basis points: 1000 = 10.00 %.
 */

export type MinorUnits = number;

const BPS_DENOMINATOR = 10_000;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function assertMinorUnits(value: number, label = 'amount'): asserts value is MinorUnits {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer in minor units, got ${String(value)}`);
  }
}

export function assertTaxRateBps(rateBps: number): void {
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > BPS_DENOMINATOR) {
    throw new MoneyError(`tax rate must be an integer between 0 and 10000 bps, got ${rateBps}`);
  }
}

/**
 * Parses a decimal string ("12", "12.5", "12.50", "-3.07") into minor units
 * without going through floating point.
 */
export function parseMajorToMinor(input: string, fractionDigits = 2): MinorUnits {
  const trimmed = input.trim().replace(',', '.');
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) throw new MoneyError(`invalid money string: "${input}"`);
  const [, sign, whole = '0', fraction = ''] = match;
  if (fraction.length > fractionDigits) {
    throw new MoneyError(`too many fraction digits in "${input}" (max ${fractionDigits})`);
  }
  const minor =
    Number(whole) * 10 ** fractionDigits + Number(fraction.padEnd(fractionDigits, '0') || '0');
  assertMinorUnits(minor);
  return sign ? -minor : minor;
}

/** Round half away from zero for a rational a/b with integer inputs. */
function divRound(numerator: number, denominator: number): number {
  const q = numerator / denominator;
  return q >= 0 ? Math.floor(q + 0.5) : -Math.floor(-q + 0.5);
}

/** Tax contained in a tax-inclusive gross amount (Turkish menu prices include KDV). */
export function taxFromInclusive(grossMinor: MinorUnits, rateBps: number): MinorUnits {
  assertMinorUnits(grossMinor, 'gross');
  assertTaxRateBps(rateBps);
  const net = divRound(grossMinor * BPS_DENOMINATOR, BPS_DENOMINATOR + rateBps);
  return grossMinor - net;
}

/** Tax to add on top of a net amount. */
export function taxOnNet(netMinor: MinorUnits, rateBps: number): MinorUnits {
  assertMinorUnits(netMinor, 'net');
  assertTaxRateBps(rateBps);
  return divRound(netMinor * rateBps, BPS_DENOMINATOR);
}

export interface LineInput {
  /** Tax-inclusive unit price including the chosen variant. */
  unitPriceMinor: MinorUnits;
  /** Sum of modifier price deltas per unit (tax-inclusive). */
  modifiersPerUnitMinor?: MinorUnits;
  quantity: number;
  taxRateBps: number;
}

export interface LineTotals {
  grossMinor: MinorUnits;
  taxMinor: MinorUnits;
  netMinor: MinorUnits;
}

export function calculateLine(input: LineInput): LineTotals {
  const { unitPriceMinor, modifiersPerUnitMinor = 0, quantity, taxRateBps } = input;
  assertMinorUnits(unitPriceMinor, 'unitPrice');
  assertMinorUnits(modifiersPerUnitMinor, 'modifiers');
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new MoneyError(`quantity must be a positive integer, got ${quantity}`);
  }
  const grossMinor = (unitPriceMinor + modifiersPerUnitMinor) * quantity;
  assertMinorUnits(grossMinor, 'line gross');
  const taxMinor = taxFromInclusive(grossMinor, taxRateBps);
  return { grossMinor, taxMinor, netMinor: grossMinor - taxMinor };
}

/**
 * Splits `totalMinor` proportionally to `weights` using the largest-remainder
 * method. The parts always sum exactly to the total (no lost kuruş).
 */
export function allocate(totalMinor: MinorUnits, weights: readonly number[]): MinorUnits[] {
  assertMinorUnits(totalMinor, 'total');
  if (weights.length === 0) throw new MoneyError('weights must not be empty');
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) {
    throw new MoneyError('weights must be finite and non-negative');
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum === 0) throw new MoneyError('weights must not all be zero');

  const sign = totalMinor < 0 ? -1 : 1;
  const absTotal = Math.abs(totalMinor);
  const exact = weights.map((w) => (absTotal * w) / weightSum);
  const parts = exact.map((x) => Math.floor(x));
  let remainder = absTotal - parts.reduce((a, b) => a + b, 0);

  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder === 0) break;
    parts[i] = (parts[i] ?? 0) + 1;
    remainder -= 1;
  }
  return parts.map((p) => p * sign);
}

/** Equal split of a total among `count` people. */
export function splitEvenly(totalMinor: MinorUnits, count: number): MinorUnits[] {
  if (!Number.isInteger(count) || count <= 0) {
    throw new MoneyError(`count must be a positive integer, got ${count}`);
  }
  return allocate(
    totalMinor,
    Array.from({ length: count }, () => 1),
  );
}

export function formatMoney(minor: MinorUnits, currency = 'TRY', locale = 'tr-TR'): string {
  assertMinorUnits(minor);
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(minor / 100);
}
