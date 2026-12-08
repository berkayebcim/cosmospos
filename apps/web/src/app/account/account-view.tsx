'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { MeResponse, MfaEnrollmentStart, SessionView } from '@orbitora/types';
import { BRAND } from '@orbitora/shared';
import { Logo } from '../../components/brand/logo';
import { RecoveryCodes } from '../../components/auth/recovery-codes';
import { TotpSetup } from '../../components/auth/totp-setup';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Badge, Card } from '../../components/ui/card';
import { PasswordField } from '../../components/ui/field';
import { OtpInput } from '../../components/ui/otp-input';
import { Spinner } from '../../components/ui/spinner';
import { api, ApiError, logout, refreshSession } from '../../lib/auth-client';
import { describeUserAgent, formatDateTime, passwordChecks } from '../../lib/auth-utils';

const errorText = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı.';

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr-TR'))
    .join('');
}

export function AccountView() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, s] = await Promise.all([
        api<MeResponse>('/auth/me'),
        api<SessionView[]>('/auth/sessions'),
      ]);
      setMe(m);
      setSessions(s);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?next=/account');
      } else {
        setLoadError(errorText(err));
      }
    }
  }, [router]);

  useEffect(() => {
    void (async () => {
      if (!(await refreshSession())) {
        router.replace('/login?next=/account');
        return;
      }
      await load();
    })();
  }, [load, router]);

  const signOut = async () => {
    await logout();
    router.replace('/login');
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg px-5 py-24">
        <Alert tone="danger" title="Hesap bilgileri yüklenemedi">
          {loadError}
        </Alert>
      </div>
    );
  }

  if (!me || !sessions) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted">
        <Spinner label="Hesap bilgileri yükleniyor" className="size-6" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-border bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="text-foreground">
            <Logo />
          </Link>
          <Button variant="secondary" size="sm" onClick={() => void signOut()}>
            Çıkış yap
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-5 py-8 sm:px-8 sm:py-10">
        <ProfileHeader me={me} />
        <div className="grid gap-6 lg:grid-cols-2">
          <PasswordCard />
          <MfaCard me={me} onChange={load} />
        </div>
        <SessionsCard
          sessions={sessions}
          onChange={load}
          onSignedOutEverywhere={() => router.replace('/login')}
        />
        <Alert tone="info" title="Panel ekranları">
          Restoran yönetim paneli (şubeler, personel, menü) sonraki geliştirme fazında bu hesapla
          erişilebilir olacak.
        </Alert>
        <p className="pb-4 text-center text-xs text-muted">{BRAND.signature}</p>
      </main>
    </div>
  );
}

function ProfileHeader({ me }: { me: MeResponse }) {
  return (
    <section className="flex flex-col gap-5 rounded-card-lg border border-border bg-surface p-6 shadow-card sm:flex-row sm:items-center">
      <div className="grid size-16 shrink-0 place-items-center rounded-2xl bg-[var(--orb-deep-navy)] text-xl font-semibold text-white">
        {initials(me.user.fullName)}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <h1 className="truncate text-xl font-semibold tracking-tight">{me.user.fullName}</h1>
        <p className="truncate text-sm text-muted">{me.user.email}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          {me.isPlatformAdmin ? <Badge tone="info">Platform yöneticisi</Badge> : null}
          {me.tenant ? <Badge>{me.tenant.name}</Badge> : null}
          {me.tenant?.isDemo ? <Badge tone="warning">Demo işletme</Badge> : null}
          {me.assignments.map((a) => (
            <Badge key={`${a.roleId}:${a.branchId ?? '*'}`} tone="success">
              {a.roleName}
              {a.branchName ? ` · ${a.branchName}` : me.isPlatformAdmin ? '' : ' · Tüm şubeler'}
            </Badge>
          ))}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:text-right">
        <dt className="text-muted sm:col-span-2">Son giriş</dt>
        <dd className="font-medium sm:col-span-2">{formatDateTime(me.user.lastLoginAt)}</dd>
      </dl>
    </section>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const valid = current.length > 0 && passwordChecks(next, confirm).every((c) => c.ok);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    api<void>('/auth/password/change', {
      method: 'POST',
      body: { currentPassword: current, newPassword: next },
    })
      .then(() => {
        setCurrent('');
        setNext('');
        setConfirm('');
        setResult({
          tone: 'success',
          text: 'Şifreniz güncellendi. Diğer cihazlardaki oturumlar sonlandırıldı.',
        });
      })
      .catch((err: unknown) => setResult({ tone: 'danger', text: errorText(err) }))
      .finally(() => setBusy(false));
  };

  return (
    <Card title="Şifre" description="Değiştirdiğinizde diğer tüm oturumlarınız kapatılır.">
      <form className="space-y-4" onSubmit={submit} noValidate>
        {result ? <Alert tone={result.tone}>{result.text}</Alert> : null}
        <PasswordField
          label="Mevcut şifre"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <PasswordField
          label="Yeni şifre"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          hint="En az 12 karakter."
        />
        <PasswordField
          label="Yeni şifre (tekrar)"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={confirm && next !== confirm ? 'Şifreler eşleşmiyor.' : null}
        />
        <Button type="submit" loading={busy} disabled={!valid}>
          Şifreyi güncelle
        </Button>
      </form>
    </Card>
  );
}

type MfaState =
  | { kind: 'idle' }
  | { kind: 'setup'; enrollment: MfaEnrollmentStart }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'disable' };

function MfaCard({ me, onChange }: { me: MeResponse; onChange: () => Promise<void> }) {
  const [state, setState] = useState<MfaState>({ kind: 'idle' });
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setCode('');
    }
  };

  const enabled = me.user.mfaEnabled;
  return (
    <Card
      title="İki adımlı doğrulama"
      description="Girişte şifrenize ek olarak authenticator uygulamanızdaki kod istenir."
      actions={enabled ? <Badge tone="success">Etkin</Badge> : <Badge>Kapalı</Badge>}
    >
      <div className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {state.kind === 'codes' ? (
          <RecoveryCodes
            codes={state.codes}
            doneLabel="Tamam"
            onDone={() => {
              setState({ kind: 'idle' });
              void onChange();
            }}
          />
        ) : state.kind === 'setup' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void call(async () => {
                const res = await api<{ recoveryCodes: string[] }>('/auth/mfa/activate', {
                  method: 'POST',
                  body: { code },
                });
                setState({ kind: 'codes', codes: res.recoveryCodes });
              });
            }}
          >
            <TotpSetup enrollment={state.enrollment} />
            <OtpInput value={code} onChange={setCode} disabled={busy} invalid={Boolean(error)} />
            <div className="flex gap-2">
              <Button type="submit" loading={busy} disabled={code.length !== 6}>
                Etkinleştir
              </Button>
              <Button variant="ghost" onClick={() => setState({ kind: 'idle' })}>
                Vazgeç
              </Button>
            </div>
          </form>
        ) : state.kind === 'disable' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void call(async () => {
                await api<void>('/auth/mfa/disable', { method: 'POST', body: { password, code } });
                setPassword('');
                setState({ kind: 'idle' });
                await onChange();
              });
            }}
          >
            <Alert tone="warning">Kapatırsanız hesabınız yalnızca şifreyle korunur.</Alert>
            <PasswordField
              label="Şifre"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <OtpInput value={code} onChange={setCode} disabled={busy} invalid={Boolean(error)} />
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="danger"
                loading={busy}
                disabled={!password || code.length !== 6}
              >
                Kapat
              </Button>
              <Button variant="ghost" onClick={() => setState({ kind: 'idle' })}>
                Vazgeç
              </Button>
            </div>
          </form>
        ) : enabled ? (
          me.isPlatformAdmin ? (
            <p className="text-sm text-muted">
              Platform yönetici hesaplarında iki adımlı doğrulama kapatılamaz.
            </p>
          ) : (
            <Button variant="secondary" onClick={() => setState({ kind: 'disable' })}>
              İki adımlı doğrulamayı kapat
            </Button>
          )
        ) : (
          <Button
            loading={busy}
            onClick={() =>
              void call(async () => {
                const enrollment = await api<MfaEnrollmentStart>('/auth/mfa/setup', {
                  method: 'POST',
                });
                setState({ kind: 'setup', enrollment });
              })
            }
          >
            Kurulumu başlat
          </Button>
        )}
      </div>
    </Card>
  );
}

function SessionsCard({
  sessions,
  onChange,
  onSignedOutEverywhere,
}: {
  sessions: SessionView[];
  onChange: () => Promise<void>;
  onSignedOutEverywhere: () => void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revoke = (id: string) => {
    setPending(id);
    setError(null);
    api<void>(`/auth/sessions/${id}`, { method: 'DELETE' })
      .then(onChange)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setPending(null));
  };

  const revokeAll = () => {
    setPending('all');
    api<void>('/auth/logout-all', { method: 'POST', withCookie: true })
      .then(onSignedOutEverywhere)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setPending(null));
  };

  return (
    <Card
      title="Açık oturumlar"
      description="Tanımadığınız bir cihaz görürseniz oturumu sonlandırın ve şifrenizi değiştirin."
      actions={
        <Button variant="danger" size="sm" loading={pending === 'all'} onClick={revokeAll}>
          Tüm cihazlardan çıkış
        </Button>
      }
    >
      {error ? (
        <div className="mb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <ul className="divide-y divide-border">
        {sessions.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium">
                {describeUserAgent(s.userAgent)}
                {s.current ? <Badge tone="success">Bu cihaz</Badge> : null}
              </p>
              <p className="text-xs text-muted">
                {s.ipAddress ?? 'IP bilinmiyor'} · Açılış {formatDateTime(s.createdAt)} · Son
                kullanım {formatDateTime(s.lastUsedAt)}
              </p>
            </div>
            {s.current ? null : (
              <Button
                variant="secondary"
                size="sm"
                loading={pending === s.id}
                onClick={() => revoke(s.id)}
              >
                Sonlandır
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
