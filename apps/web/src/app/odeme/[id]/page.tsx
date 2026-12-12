import type { Metadata } from 'next';
import { PaymentResult } from '../../../components/guest/payment-result';

export const metadata: Metadata = {
  title: 'Ödeme',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PaymentResult id={id} />;
}
