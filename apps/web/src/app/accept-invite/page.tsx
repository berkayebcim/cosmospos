import type { Metadata } from 'next';
import { AuthShell } from '../../components/auth/auth-shell';
import { AcceptInvite } from './accept-invite';

export const metadata: Metadata = { title: 'Daveti kabul et', robots: { index: false } };

export default function AcceptInvitePage() {
  return (
    <AuthShell>
      <AcceptInvite />
    </AuthShell>
  );
}
