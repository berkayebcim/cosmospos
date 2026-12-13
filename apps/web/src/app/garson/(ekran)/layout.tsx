import type { Metadata } from 'next';
import { StaffShell } from '../../../components/shell/staff-shell';

export const metadata: Metadata = {
  title: { default: 'Garson', template: '%s · CosmosPos' },
  robots: { index: false },
};

export default function GarsonLayout({ children }: { children: React.ReactNode }) {
  return <StaffShell area="waiter">{children}</StaffShell>;
}
