'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthHeading } from '../../components/auth/auth-shell';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Field } from '../../components/ui/field';
import { api, ApiError } from '../../lib/auth-client';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    api<void>('/auth/password/forgot', { method: 'POST', auth: false, body: { email } })
      .then(() => setSent(true))
      .catch((err: unknown) =>
        setError(
          err instanceof ApiError
            ? err.message
            : 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.',
        ),
      )
      .finally(() => setBusy(false));
  };

  const back = (
    <p className="text-center text-sm">
      <Link href="/login" className="font-medium text-primary hover:underline">
        Girişe dön
      </Link>
    </p>
  );

  if (sent) {
    return (
      <>
        <AuthHeading
          title="E-postanızı kontrol edin"
          subtitle="Bu adrese kayıtlı etkin bir hesap varsa şifre sıfırlama bağlantısı gönderildi."
        />
        <Alert tone="info">
          Bağlantı bir saat geçerlidir. Birkaç dakika içinde gelmezse gereksiz (spam) klasörüne
          bakın veya işletme yöneticinizden bağlantı isteyin.
        </Alert>
        <div className="mt-6">{back}</div>
      </>
    );
  }

  return (
    <>
      <AuthHeading
        title="Şifremi unuttum"
        subtitle="Hesabınızın e-posta adresini girin; size sıfırlama bağlantısı gönderelim."
      />
      <form className="space-y-5" onSubmit={submit} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field
          label="E-posta"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
        />
        <Button type="submit" block size="lg" loading={busy} disabled={!email}>
          Bağlantı gönder
        </Button>
        {back}
      </form>
    </>
  );
}
