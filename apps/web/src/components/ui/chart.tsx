import { formatNumber } from '../../lib/format';

/**
 * Accessible bar chart: SVG for sighted users, the same data as a table for
 * screen readers. Values are shown on hover (title) and above each bar.
 */
export function BarChart({
  data,
  label,
  unit = '',
  height = 180,
}: {
  data: { label: string; value: number }[];
  label: string;
  unit?: string;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 100 / Math.max(1, data.length);
  return (
    <figure className="w-full">
      <div className="relative" style={{ height }} aria-hidden>
        <div className="absolute inset-0 flex flex-col justify-between">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="border-t border-dashed border-border/80" />
          ))}
        </div>
        <div className="absolute inset-0 flex items-end">
          {data.map((d) => {
            const pct = (d.value / max) * 100;
            return (
              <div
                key={d.label}
                className="group flex h-full flex-col items-center justify-end px-[3px]"
                style={{ width: `${w}%` }}
              >
                <span className="mb-1 text-[11px] font-medium tabular-nums text-muted opacity-0 transition group-hover:opacity-100">
                  {formatNumber(d.value)}
                </span>
                <div
                  title={`${d.label}: ${formatNumber(d.value)}${unit}`}
                  className="w-full max-w-9 rounded-t-md bg-gradient-to-t from-primary/70 to-primary transition-[height] duration-500 ease-out group-hover:to-emerald"
                  style={{
                    height: `${Math.max(pct, d.value > 0 ? 3 : 1)}%`,
                    opacity: d.value > 0 ? 1 : 0.35,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex" aria-hidden>
        {data.map((d) => (
          <span
            key={d.label}
            className="truncate text-center text-[11px] text-muted"
            style={{ width: `${w}%` }}
          >
            {d.label}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>
                {d.value}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Horizontal usage meter (e.g. 2 / 3 branches of the plan). */
export function UsageMeter({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const tone =
    limit && used >= limit ? 'bg-danger' : limit && pct >= 80 ? 'bg-warning' : 'bg-primary';
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular-nums text-muted">
          {formatNumber(used)} / {limit === null ? 'Sınırsız' : formatNumber(limit)}
        </span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-muted"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit ?? used}
        aria-valuenow={used}
      >
        <div
          className={`h-full rounded-full ${tone} transition-[width] duration-500`}
          style={{ width: limit === null ? '100%' : `${pct}%`, opacity: limit === null ? 0.25 : 1 }}
        />
      </div>
    </div>
  );
}
