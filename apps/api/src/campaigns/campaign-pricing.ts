import type { Tx } from '../prisma/prisma.service.js';

export interface CampaignRule {
  id: string;
  name: string;
  kind: 'percent' | 'fixed_price';
  percentBps: number | null;
  priceMinor: number | null;
  productIds: string[];
  categoryIds: string[];
  daysOfWeek: number[];
  startMinute: number | null;
  endMinute: number | null;
  startsOn: string | null;
  endsOn: string | null;
}

export interface LocalClock {
  /** YYYY-MM-DD in the branch time zone. */
  date: string;
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  isoDay: number;
  minute: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function localClock(timeZone: string, now = new Date()): LocalClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    isoDay: WEEKDAYS.indexOf(get('weekday')) + 1,
    minute: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

const onDay = (r: CampaignRule, isoDay: number) =>
  r.daysOfWeek.length === 0 || r.daysOfWeek.includes(isoDay);

/** Whether the rule is running at the given branch-local moment. */
export function isRunning(r: CampaignRule, c: LocalClock): boolean {
  if (r.startsOn && c.date < r.startsOn) return false;
  if (r.endsOn && c.date > r.endsOn) return false;
  if (r.startMinute === null || r.endMinute === null) return onDay(r, c.isoDay);
  if (r.startMinute < r.endMinute) {
    return onDay(r, c.isoDay) && c.minute >= r.startMinute && c.minute < r.endMinute;
  }
  // Runs past midnight: today's evening part, or the tail of yesterday's window.
  const yesterday = c.isoDay === 1 ? 7 : c.isoDay - 1;
  return (
    (onDay(r, c.isoDay) && c.minute >= r.startMinute) ||
    (onDay(r, yesterday) && c.minute < r.endMinute)
  );
}

/**
 * Lowest campaign price for one unit; never raises a price. Fixed prices apply only to
 * products without variants (a single price cannot stand for several sizes).
 */
export function campaignPrice(
  listPriceMinor: number,
  product: { id: string; categoryIds: string[]; hasVariants: boolean },
  running: CampaignRule[],
): { priceMinor: number; campaign: { id: string; name: string } | null } {
  let best = { priceMinor: listPriceMinor, campaign: null as { id: string; name: string } | null };
  for (const r of running) {
    const hit =
      r.productIds.includes(product.id) ||
      product.categoryIds.some((c) => r.categoryIds.includes(c));
    if (!hit) continue;
    let price: number | null = null;
    if (r.kind === 'percent' && r.percentBps) {
      price = Math.round((listPriceMinor * (10_000 - r.percentBps)) / 10_000);
    } else if (r.kind === 'fixed_price' && r.priceMinor !== null && !product.hasVariants) {
      price = r.priceMinor;
    }
    if (price !== null && price < best.priceMinor) {
      best = { priceMinor: price, campaign: { id: r.id, name: r.name } };
    }
  }
  return best;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Campaigns of the tenant that cover the branch and are running now in its time zone. */
export async function runningCampaigns(
  tx: Tx,
  tenantId: string,
  branchId: string,
  timeZone: string,
  now = new Date(),
): Promise<CampaignRule[]> {
  const rows = await tx.campaign.findMany({
    where: { tenantId, isActive: true, OR: [{ branchId: null }, { branchId }] },
  });
  const clock = localClock(timeZone, now);
  return rows
    .map((r): CampaignRule => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      percentBps: r.percentBps,
      priceMinor: r.priceMinor,
      productIds: r.productIds,
      categoryIds: r.categoryIds,
      daysOfWeek: r.daysOfWeek,
      startMinute: r.startMinute,
      endMinute: r.endMinute,
      startsOn: day(r.startsOn),
      endsOn: day(r.endsOn),
    }))
    .filter((r) => isRunning(r, clock));
}
