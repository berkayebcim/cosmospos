import Link from 'next/link';
import type { ReactNode } from 'react';
import { BRAND } from '@orbitora/shared';
import { Logo, LogoMark } from '../brand/logo';

const POINTS = [
  {
    title: 'İki adımlı doğrulama',
    text: 'Authenticator uygulamasıyla ek güvenlik; platform yöneticileri için zorunlu.',
  },
  { title: 'Cihaz bazlı oturumlar', text: 'Açık oturumlarınızı görün, tek tıkla sonlandırın.' },
  {
    title: 'Denetim kaydı',
    text: 'Kritik her işlem kim, ne zaman, nereden bilgisiyle kaydedilir.',
  },
];

/** Split layout for sign-in flows: brand panel (lg+) and a focused form column. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-[var(--orb-sidebar)] text-[var(--orb-sidebar-foreground)] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-40 size-[34rem] rounded-full border border-white/8"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-20 -top-20 size-[22rem] rounded-full border border-white/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-48 -left-24 size-[30rem] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--orb-emerald)_35%,transparent),transparent_65%)]"
        />
        <Link
          href="/"
          className="relative w-fit rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--orb-emerald)]"
        >
          <Logo />
        </Link>
        <div className="relative max-w-md space-y-8">
          <div className="space-y-3">
            <p className="text-3xl font-semibold leading-tight tracking-tight text-white">
              {BRAND.slogan}
            </p>
            <p className="text-base text-white/70">{BRAND.sloganTr}</p>
          </div>
          <ul className="space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3">
                <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-[var(--orb-emerald)]/20 text-[var(--orb-emerald)]">
                  <svg
                    viewBox="0 0 24 24"
                    className="size-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    aria-hidden
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <span>
                  <span className="block text-sm font-semibold text-white">{p.title}</span>
                  <span className="block text-sm text-white/65">{p.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/45">{BRAND.signature}</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between lg:hidden">
          <Link href="/" className="inline-flex items-center gap-2 text-foreground">
            <LogoMark className="size-7" />
            <span className="text-sm font-semibold tracking-[0.18em]">{BRAND.productName}</span>
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[26rem] animate-[orb-rise_.35s_ease-out]">{children}</div>
        </div>
        <p className="text-center text-xs text-muted lg:hidden">{BRAND.signature}</p>
      </main>
    </div>
  );
}

export function AuthHeading({ title, subtitle }: { title: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-8 space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
      {subtitle ? <p className="text-[15px] text-muted">{subtitle}</p> : null}
    </div>
  );
}
