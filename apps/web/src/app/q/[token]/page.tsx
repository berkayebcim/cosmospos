import type { Metadata } from 'next';
import { GuestMenu } from '../../../components/guest/guest-menu';

// Table QR links are private per table: keep them out of search engines.
export const metadata: Metadata = {
  title: 'Menü',
  robots: { index: false, follow: false },
};

export default async function QrMenuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GuestMenu token={token} />;
}
