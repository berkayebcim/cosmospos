const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

type Hours = Partial<Record<(typeof DAYS)[number], { open: string; close: string }[]>>;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * Whether the branch is open at `now` in its own time zone. A close time at or
 * before the open time runs past midnight into the next day. Returns null when
 * no hours are configured (unknown, not "closed").
 */
export function isOpenNow(hours: unknown, timeZone: string, now = new Date()): boolean | null {
  const h = (hours ?? {}) as Hours;
  if (!DAYS.some((d) => h[d]?.length)) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const weekday = parts
    .find((p) => p.type === 'weekday')!
    .value.slice(0, 3)
    .toLowerCase();
  const day = DAYS.indexOf(weekday as (typeof DAYS)[number]);
  const nowMin =
    Number(parts.find((p) => p.type === 'hour')!.value) * 60 +
    Number(parts.find((p) => p.type === 'minute')!.value);

  for (const i of h[DAYS[day]!] ?? []) {
    const open = minutes(i.open);
    const close = minutes(i.close);
    if (close > open ? nowMin >= open && nowMin < close : nowMin >= open) return true;
  }
  // Yesterday's interval that runs past midnight.
  for (const i of h[DAYS[(day + 6) % 7]!] ?? []) {
    const open = minutes(i.open);
    const close = minutes(i.close);
    if (close <= open && nowMin < close) return true;
  }
  return false;
}
