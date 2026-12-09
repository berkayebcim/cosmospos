import type { Metadata } from 'next';
import { SalonDisplay } from '../../../components/display/salon-display';

// Screen links are secret per screen: keep them out of search engines.
export const metadata: Metadata = {
  title: 'Salon ekranı',
  robots: { index: false, follow: false },
};

export default async function DisplayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SalonDisplay token={token} />;
}
