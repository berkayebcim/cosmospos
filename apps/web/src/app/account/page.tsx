import type { Metadata } from 'next';
import { AccountView } from './account-view';

export const metadata: Metadata = { title: 'Hesabım', robots: { index: false } };

export default function AccountPage() {
  return <AccountView />;
}
