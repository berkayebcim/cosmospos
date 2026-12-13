import type { Metadata } from 'next';
import { StaffShell } from '../../../components/shell/staff-shell';

export const metadata: Metadata = {
  title: { default: 'Mutfak', template: '%s · CosmosPos' },
  robots: { index: false },
};

export default function MutfakLayout({ children }: { children: React.ReactNode }) {
  return <StaffShell area="kitchen">{children}</StaffShell>;
}
