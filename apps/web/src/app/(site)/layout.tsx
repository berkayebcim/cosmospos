import Link from 'next/link';
import type { ReactNode } from 'react';
import { BRAND } from '@cosmospos/shared';
import { ThemeToggle } from '../../components/shell/theme-toggle';
import { Logo } from '../../components/brand/logo';
import { Signature } from '../../components/brand/signature';

const NAV = [
  { href: '/#ozellikler', label: 'Özellikler' },
  { href: '/#platformlar', label: 'Online platformlar' },
  { href: '/#paketler', label: 'Paketler' },
  { href: '/#sss', label: 'SSS' },
];

/** Public marketing site shell: header, content, legal footer. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a
        href="#icerik"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-card"
      >
        İçeriğe geç
      </a>
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label={`${BRAND.productName} ana sayfa`}>
            <Logo size="sm" />
          </Link>
          <nav aria-label="Site menüsü" className="hidden items-center gap-6 text-sm md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="text-muted transition hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/login"
              className="inline-flex h-10 items-center rounded-lg px-3 text-sm whitespace-nowrap font-medium text-foreground transition hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Giriş yap
            </Link>
            <a
              href="/#demo"
              className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm whitespace-nowrap font-medium text-primary-foreground transition hover:-translate-y-px hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="sm:hidden">Demo</span>
              <span className="hidden sm:inline">Demo talep et</span>
            </a>
          </div>
        </div>
      </header>
      <main id="icerik">{children}</main>
      <footer className="border-t border-border bg-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="space-y-3">
            <Logo size="sm" />
            <p className="max-w-sm text-sm text-muted">{BRAND.sloganTr}</p>
            <Signature kind="productBy" />
          </div>
          <nav aria-label="Ürün" className="grid content-start gap-2 text-sm">
            <span className="font-semibold">Ürün</span>
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="text-muted hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <nav aria-label="Yasal" className="grid content-start gap-2 text-sm">
            <span className="font-semibold">Yasal</span>
            <Link href="/kvkk" className="text-muted hover:text-foreground">
              KVKK aydınlatma metni
            </Link>
            <Link href="/gizlilik" className="text-muted hover:text-foreground">
              Gizlilik politikası
            </Link>
            <Link href="/cerez" className="text-muted hover:text-foreground">
              Çerez politikası
            </Link>
            <Link href="/kullanim-sartlari" className="text-muted hover:text-foreground">
              Kullanım şartları
            </Link>
          </nav>
        </div>
        <div className="border-t border-border py-4 text-center text-xs text-muted">
          © {new Date().getFullYear()} {BRAND.company}. {BRAND.productName}
        </div>
      </footer>
    </>
  );
}
