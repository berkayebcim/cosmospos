import type { Metadata } from 'next';
import { AuthShell } from '../../components/auth/auth-shell';
import { ForgotPassword } from './forgot-password';

export const metadata: Metadata = { title: 'Şifremi unuttum', robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotPassword />
    </AuthShell>
  );
}
