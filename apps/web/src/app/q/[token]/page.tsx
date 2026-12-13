import type { Metadata } from 'next';
import { Fraunces } from 'next/font/google';
import { GuestMenu } from '../../../components/guest/guest-menu';

// Serif display face for the guest menu only (menus read like a printed card).
const display = Fraunces({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-guest-display',
  display: 'swap',
});

// Table QR links are private per table: keep them out of search engines.
export const metadata: Metadata = {
  title: 'Menü',
  robots: { index: false, follow: false },
};

export default async function QrMenuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className={`${display.variable} guest-theme min-h-dvh`}>
      <GuestMenu token={token} />
    </div>
  );
}
