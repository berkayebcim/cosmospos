import type { Metadata } from 'next';
import { Karla, Playfair_Display } from 'next/font/google';
import { GuestMenu } from '../../../components/guest/guest-menu';

// Guest menu type: a serif for dish and section names (reads like a printed card),
// a warm humanist sans for descriptions and prices. Self-hosted by next/font.
const display = Playfair_Display({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-guest-display',
  display: 'swap',
});
const body = Karla({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-guest-body',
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
    <div className={`${display.variable} ${body.variable} guest-theme min-h-dvh`}>
      <GuestMenu token={token} />
    </div>
  );
}
