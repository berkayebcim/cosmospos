import type { Metadata } from 'next';
import { AuthShell } from '../../../components/auth/auth-shell';
import { LoginFlow } from '../../login/login-flow';

export const metadata: Metadata = { title: 'Mutfak girişi', robots: { index: false } };

export default function MutfakLoginPage() {
  return (
    <AuthShell>
      <LoginFlow portal="kitchen" />
    </AuthShell>
  );
}
