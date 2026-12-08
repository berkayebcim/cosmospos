import type { Metadata } from 'next';
import { AuthShell } from '../../components/auth/auth-shell';
import { ResetPassword } from './reset-password';

export const metadata: Metadata = { title: 'Şifre sıfırla', robots: { index: false } };

export default function ResetPasswordPage() {
  return (
    <AuthShell>
      <ResetPassword />
    </AuthShell>
  );
}
