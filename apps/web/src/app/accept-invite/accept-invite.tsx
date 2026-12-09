'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { InvitationInfo } from '@cosmospos/types';
import { AuthHeading } from '../../components/auth/auth-shell';
import { NewPasswordForm } from '../../components/auth/password-form';
import { useHashToken } from '../../components/auth/use-hash-token';
import { Alert } from '../../components/ui/alert';
import { Spinner } from '../../components/ui/spinner';
import { api, ApiError } from '../../lib/auth-client';
import { formatDateTime } from '../../lib/auth-utils';

export function AcceptInvite() {
  const { token, ready } = useHashToken();
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      setError('Davet bağlantısı eksik veya hatalı. Bağlantıyı yöneticinizden tekrar isteyin.');
      return;
    }
    api<InvitationInfo>('/auth/invitations/inspect', {
      method: 'POST',
      auth: false,
      body: { token },
    })
      .then(setInfo)
      .catch((err: unknown) =>
        setError(err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı.'),
      );
  }, [ready, token]);

  const accept = (password: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    api<void>('/auth/invitations/accept', {
      method: 'POST',
      auth: false,
      body: { token, password },
    })
      .then(() => setDone(true))
      .catch((err: unknown) =>
        setError(err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı.'),
      )
      .finally(() => setBusy(false));
  };

  if (done) {
    return (
      <>
        <AuthHeading
          title="Hesabınız hazır"
          subtitle="Şifreniz kaydedildi. Artık giriş yapabilirsiniz."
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

  if (!info) {
    return error ? (
      <>
        <AuthHeading title="Davet açılamadı" />
        <Alert tone="danger">{error}</Alert>
      </>
    ) : (
      <div className="grid place-items-center py-16 text-muted">
        <Spinner label="Davet kontrol ediliyor" className="size-6" />
      </div>
    );
  }

  return (
    <>
      <AuthHeading
        title={
          info.tenantName ? `${info.tenantName} ekibine katılın` : 'CosmosPos davetinizi kabul edin'
        }
        subtitle={`${info.fullName}, hesabınız için bir şifre belirleyin.`}
      />
      <NewPasswordForm
        submitLabel="Şifreyi kaydet ve hesabı etkinleştir"
        busy={busy}
        onSubmit={accept}
        before={
          <>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="rounded-xl border border-border bg-surface-muted px-4 py-3 text-sm">
              <p className="text-muted">Hesap</p>
              <p className="font-medium">{info.email}</p>
              <p className="mt-1 text-xs text-muted">
                Bağlantının son geçerlilik tarihi: {formatDateTime(info.expiresAt)}
              </p>
            </div>
          </>
        }
      />
    </>
  );
}
