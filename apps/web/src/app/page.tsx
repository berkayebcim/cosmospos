import Link from 'next/link';
import { BRAND } from '@orbitora/shared';

/**
 * Phase 1 entry page. The full marketing site is built in Phase 13 and the
 * logo system in Phase 3; until then this page only states what exists.
 */
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-4 py-16 sm:px-6">
      <div className="space-y-4">
        <p className="text-sm font-medium tracking-[0.2em] text-primary">
          {BRAND.category.toUpperCase()}
        </p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{BRAND.productName}</h1>
        <p className="text-2xl text-foreground/90">{BRAND.slogan}</p>
        <p className="max-w-xl text-muted">{BRAND.sloganTr}</p>
      </div>

      <section
        aria-labelledby="build-status"
        className="rounded-card border border-border bg-surface p-6 shadow-card"
      >
        <h2 id="build-status" className="text-base font-semibold">
          Geliştirme durumu
        </h2>
        <p className="mt-2 text-sm text-muted">
          Altyapı ve kimlik doğrulama hazır: giriş, iki adımlı doğrulama, davet ve oturum yönetimi
          çalışıyor. Panel, QR menü, mutfak, garson ve kasa ekranları sonraki fazlarda eklenecek.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/login"
            className="inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:-translate-y-px hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:translate-y-0"
          >
            Giriş yap
          </Link>
          <Link
            href="/status"
            className="inline-flex items-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Sistem durumunu görüntüle
          </Link>
        </div>
      </section>

      <footer className="text-xs text-muted">{BRAND.signature}</footer>
    </main>
  );
}
