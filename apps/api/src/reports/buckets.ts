/** Calendar helpers on plain YYYY-MM-DD business dates (no time zone involved). */

export type Granularity = 'day' | 'week' | 'month';

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Start of the bucket containing `date`: the day, its ISO week's Monday, or the 1st. */
export function bucketStart(date: string, g: Granularity): string {
  if (g === 'day') return date;
  if (g === 'month') return `${date.slice(0, 7)}-01`;
  const ms = toUtc(date);
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // Monday = 0
  return fmt(ms - dow * 86_400_000);
}

/** Every bucket start from `from` to `to` inclusive, so empty periods still show. */
export function bucketStarts(from: string, to: string, g: Granularity): string[] {
  const out: string[] = [];
  let cur = bucketStart(from, g);
  const end = toUtc(to);
  while (toUtc(cur) <= end) {
    out.push(cur);
    if (g === 'day') cur = fmt(toUtc(cur) + 86_400_000);
    else if (g === 'week') cur = fmt(toUtc(cur) + 7 * 86_400_000);
    else {
      const d = new Date(toUtc(cur));
      cur = fmt(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    }
  }
  return out;
}
