import type { Metadata } from 'next';
import { Overview } from './overview';

export const metadata: Metadata = { title: 'Genel Bakış' };

export default function OverviewPage() {
  return <Overview />;
}
