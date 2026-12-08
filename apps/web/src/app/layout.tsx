import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { BRAND } from '@orbitora/shared';
import { THEME_INIT_SCRIPT } from '../lib/theme';
import { ToastProvider } from '../components/ui/overlay';
import './globals.css';

const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: {
    default: `${BRAND.productName} — ${BRAND.category}`,
    template: `%s · ${BRAND.productName}`,
  },
  description: BRAND.sloganTr,
  applicationName: BRAND.productName,
  authors: [{ name: BRAND.company }],
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F5F7F8' },
    { media: '(prefers-color-scheme: dark)', color: '#0D1A24' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Applies a saved light/dark choice before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
