import type { Metadata } from 'next';
import Link from 'next/link';
import { BRAND } from '@cosmospos/shared';
import { fetchHealth } from '@/lib/api';

export const metadata: Metadata = { title: 'Sistem durumu' };
export const dynamic = 'force-dynamic';

function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
        ok ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
      }`}
    >
      <span aria-hidden className={`size-1.5 rounded-full ${ok ? 'bg-success' : 'bg-danger'}`} />
      {children}
    </span>
  );
}

export default async function StatusPage() {
  const health = await fetchHealth();

  return (
    <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <Link href="/" className="text-sm text-muted hover:text-foreground">
        ← {BRAND.productName}
      </Link>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">Sistem durumu</h1>
      <p className="mt-2 text-sm text-muted">Canlı API sağlık kontrolü (önbelleğe alınmaz).</p>

      <dl className="mt-8 divide-y divide-border rounded-card border border-border bg-surface shadow-card">
        <div className="flex items-center justify-between gap-4 p-4">
          <dt className="text-sm font-medium">API</dt>
          <dd>
            {health.reachable ? (
              <Badge ok={health.body.status === 'ok'}>
                {health.body.status === 'ok' ? 'Çalışıyor' : 'Kısıtlı'} · v{health.body.version}
              </Badge>
            ) : (
              <Badge ok={false}>Ulaşılamıyor</Badge>
            )}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4 p-4">
          <dt className="text-sm font-medium">Veritabanı (PostgreSQL)</dt>
          <dd>
            {health.reachable ? (
              <Badge ok={health.body.checks.database.status === 'up'}>
                {health.body.checks.database.status === 'up'
                  ? `Bağlı · ${health.body.checks.database.latencyMs} ms`
                  : 'Bağlantı yok'}
              </Badge>
            ) : (
              <Badge ok={false}>Bilinmiyor</Badge>
            )}
          </dd>
        </div>
        {health.reachable ? (
          <div className="flex items-center justify-between gap-4 p-4">
            <dt className="text-sm font-medium">Son kontrol</dt>
            <dd className="text-sm tabular-nums text-muted">
              {new Date(health.body.timestamp).toLocaleString('tr-TR', {
                timeZone: 'Europe/Istanbul',
              })}
            </dd>
          </div>
        ) : (
          <div className="p-4 text-sm text-danger" role="alert">
            API&apos;ye bağlanılamadı: {health.error}
          </div>
        )}
      </dl>
    </main>
  );
}
