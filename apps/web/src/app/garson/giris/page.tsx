import type { Metadata } from 'next';
import { AuthShell } from '../../../components/auth/auth-shell';
import { LoginFlow } from '../../login/login-flow';

export const metadata: Metadata = { title: 'Garson girişi', robots: { index: false } };

export default function GarsonLoginPage() {
  return (
    <AuthShell>
      <LoginFlow portal="waiter" />
    </AuthShell>
  );
}
