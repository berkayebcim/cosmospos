import type { Metadata } from 'next';
import { AuthShell } from '../../components/auth/auth-shell';
import { LoginFlow } from './login-flow';

export const metadata: Metadata = { title: 'Giriş yap', robots: { index: false } };

export default function LoginPage() {
  return (
    <AuthShell>
      <LoginFlow />
    </AuthShell>
  );
}
