'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthHeading } from '../../components/auth/auth-shell';
import { NewPasswordForm } from '../../components/auth/password-form';
import { useHashToken } from '../../components/auth/use-hash-token';
import { Alert } from '../../components/ui/alert';
import { Spinner } from '../../components/ui/spinner';
import { api, ApiError } from '../../lib/auth-client';

export function ResetPassword() {
  const { token, ready } = useHashToken();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!ready) {
    return (
      <div className="grid place-items-center py-16 text-muted">
        <Spinner label="Yükleniyor" className="size-6" />
      </div>
    );
  }

  if (done) {
    return (
      <>
        <AuthHeading
          title="Şifreniz güncellendi"
          subtitle="Güvenliğiniz için tüm cihazlardaki açık oturumlar sonlandırıldı."
        />
        <Link
          href="/login"
          className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary text-base font-medium text-primary-foreground shadow-card transition hover:-translate-y-px"
        >
          Giriş yap
        </Link>
      </>
    );
  }

  if (!token) {
    return (
      <>
        <AuthHeading title="Bağlantı geçersiz" />
        <Alert tone="danger">
          Şifre sıfırlama bağlantısı eksik veya hatalı. İşletme yöneticinizden yeni bir bağlantı
          isteyin.
        </Alert>
      </>
    );
  }

  const submit = (password: string) => {
    setBusy(true);
    setError(null);
    api<void>('/auth/password/reset', { method: 'POST', auth: false, body: { token, password } })
      .then(() => setDone(true))
      .catch((err: unknown) =>
        setError(err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı.'),
      )
      .finally(() => setBusy(false));
  };

  return (
    <>
      <AuthHeading
        title="Yeni şifre belirleyin"
        subtitle="Bağlantı 1 saat geçerlidir ve yalnızca bir kez kullanılabilir."
      />
      <NewPasswordForm
        submitLabel="Şifreyi güncelle"
        busy={busy}
        onSubmit={submit}
        before={error ? <Alert tone="danger">{error}</Alert> : null}
      />
    </>
  );
}
