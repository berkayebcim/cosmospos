'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import type {
  AuthOptions,
  AuthenticatedResponse,
  LoginResponse,
  MfaEnrollmentComplete,
  MfaEnrollmentStart,
} from '@cosmospos/types';
import { AuthHeading } from '../../components/auth/auth-shell';
import { RecoveryCodes } from '../../components/auth/recovery-codes';
import { TotpSetup } from '../../components/auth/totp-setup';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Field, PasswordField } from '../../components/ui/field';
import { OtpInput } from '../../components/ui/otp-input';
import { api, ApiError, setSession } from '../../lib/auth-client';
import { safeNextPath } from '../../lib/auth-utils';

type Step =
  | { kind: 'credentials' }
  | { kind: 'mfa'; challengeToken: string }
  | { kind: 'enroll'; challengeToken: string; enrollment: MfaEnrollmentStart | null }
  | { kind: 'recovery-codes'; codes: string[] };

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.';

export type LoginPortal = 'management' | 'waiter' | 'kitchen';

const PORTAL_COPY: Record<LoginPortal, { title: string; subtitle: string; home: string }> = {
  management: {
    title: 'Yönetim girişi',
    subtitle: 'İşletme sahibi, müdür ve kasiyer hesaplarıyla giriş yapın.',
    home: '/app',
  },
  waiter: {
    title: 'Garson girişi',
    subtitle: 'Masalar, siparişler ve servis çağrıları için giriş yapın.',
    home: '/garson',
  },
  kitchen: {
    title: 'Mutfak girişi',
    subtitle: 'Mutfak fişleri ve sipariş hazırlığı için giriş yapın.',
    home: '/mutfak',
  },
};

/** Login links shown under each form, to the two other logins. */
const PORTAL_LINKS: { portal: LoginPortal; label: string; href: string }[] = [
  { portal: 'management', label: 'Yönetim girişi', href: '/login' },
  { portal: 'waiter', label: 'Garson girişi', href: '/garson/giris' },
  { portal: 'kitchen', label: 'Mutfak girişi', href: '/mutfak/giris' },
];

export function LoginFlow({ portal = 'management' }: { portal?: LoginPortal }) {
  const copy = PORTAL_COPY[portal];
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [byEmail, setByEmail] = useState(false);

  useEffect(() => {
    api<AuthOptions>('/auth/options', { auth: false })
      .then((o) => setByEmail(o.passwordResetByEmail))
      .catch(() => setByEmail(false));
  }, []);

  const finish = () => {
    if (portal !== 'management') {
      router.replace(copy.home);
      return;
    }
    router.replace(safeNextPath(new URLSearchParams(window.location.search).get('next')));
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCredentials = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        auth: false,
        withCookie: true,
        body: { email, password, portal },
      });
      setPassword('');
      if (res.status === 'authenticated') {
        setSession(res);
        finish();
      } else if (res.status === 'mfa_required') {
        setStep({ kind: 'mfa', challengeToken: res.challengeToken });
      } else {
        setStep({ kind: 'enroll', challengeToken: res.challengeToken, enrollment: null });
        const enrollment = await api<MfaEnrollmentStart>('/auth/mfa/enroll/start', {
          method: 'POST',
          auth: false,
          body: { challengeToken: res.challengeToken },
        });
        setStep({ kind: 'enroll', challengeToken: res.challengeToken, enrollment });
      }
    });
  };

  const submitMfa = (challengeToken: string, value = code) =>
    run(async () => {
      const res = await api<AuthenticatedResponse>('/auth/mfa/verify', {
        method: 'POST',
        auth: false,
        withCookie: true,
        body: useRecovery
          ? { challengeToken, recoveryCode: recovery, portal }
          : { challengeToken, code: value, portal },
      });
      setSession(res);
      finish();
    }).finally(() => setCode(''));

  const submitEnrollment = (challengeToken: string, value = code) =>
    run(async () => {
      const res = await api<MfaEnrollmentComplete>('/auth/mfa/enroll/confirm', {
        method: 'POST',
        auth: false,
        withCookie: true,
        body: { challengeToken, code: value, portal },
      });
      setSession(res);
      setStep({ kind: 'recovery-codes', codes: res.recoveryCodes });
    }).finally(() => setCode(''));

  const restart = () => {
    setStep({ kind: 'credentials' });
    setError(null);
    setCode('');
    setRecovery('');
    setUseRecovery(false);
  };

  if (step.kind === 'recovery-codes') {
    return (
      <>
        <AuthHeading
          title="İki adımlı doğrulama etkin"
          subtitle="Hesabınız artık ek bir doğrulama katmanıyla korunuyor."
        />
        <RecoveryCodes codes={step.codes} onDone={finish} />
      </>
    );
  }

  if (step.kind === 'enroll') {
    return (
      <>
        <AuthHeading
          title="İki adımlı doğrulamayı kurun"
          subtitle="Platform yönetici hesapları için iki adımlı doğrulama zorunludur."
        />
        <div className="space-y-6">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {step.enrollment ? (
            <>
              <TotpSetup enrollment={step.enrollment} />
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitEnrollment(step.challengeToken);
                }}
              >
                <OtpInput
                  value={code}
                  onChange={setCode}
                  onComplete={(v) => void submitEnrollment(step.challengeToken, v)}
                  disabled={busy}
                  invalid={Boolean(error)}
                />
                <Button type="submit" block size="lg" loading={busy} disabled={code.length !== 6}>
                  Doğrula ve etkinleştir
                </Button>
              </form>
            </>
          ) : null}
          <Button variant="ghost" block onClick={restart}>
            Başka bir hesapla giriş yap
          </Button>
        </div>
      </>
    );
  }

  if (step.kind === 'mfa') {
    return (
      <>
        <AuthHeading
          title="Doğrulama kodu"
          subtitle={
            useRecovery
              ? 'Kaydettiğiniz kurtarma kodlarından birini girin. Her kod yalnızca bir kez kullanılabilir.'
              : 'Authenticator uygulamanızdaki 6 haneli kodu girin.'
          }
        />
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            void submitMfa(step.challengeToken);
          }}
        >
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {useRecovery ? (
            <Field
              label="Kurtarma kodu"
              value={recovery}
              onChange={(e) => setRecovery(e.target.value)}
              placeholder="xxxxx-xxxxx"
              autoComplete="off"
              autoFocus
              required
            />
          ) : (
            <OtpInput
              value={code}
              onChange={setCode}
              onComplete={(v) => void submitMfa(step.challengeToken, v)}
              disabled={busy}
              invalid={Boolean(error)}
            />
          )}
          <Button
            type="submit"
            block
            size="lg"
            loading={busy}
            disabled={useRecovery ? recovery.trim().length < 10 : code.length !== 6}
          >
            Doğrula
          </Button>
          <div className="flex flex-col items-center gap-2 text-sm">
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                setUseRecovery((v) => !v);
                setError(null);
              }}
            >
              {useRecovery ? 'Authenticator kodu kullan' : 'Kurtarma kodu kullan'}
            </button>
            <button type="button" className="text-muted hover:text-foreground" onClick={restart}>
              Geri dön
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={copy.title} subtitle={copy.subtitle} />
      <form className="space-y-5" onSubmit={submitCredentials} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field
          label="E-posta"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ornek@restoraniniz.com"
          required
          autoFocus
        />
        <PasswordField
          label="Şifre"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Button type="submit" block size="lg" loading={busy} disabled={!email || !password}>
          Giriş yap
        </Button>
        {byEmail ? (
          <p className="text-center text-sm">
            <Link href="/forgot-password" className="font-medium text-primary hover:underline">
              Şifremi unuttum
            </Link>
          </p>
        ) : (
          <p className="text-center text-sm text-muted">
            Şifrenizi mi unuttunuz? İşletme yöneticinizden yeni bir sıfırlama bağlantısı isteyin.
          </p>
        )}
        <nav
          aria-label="Diğer girişler"
          className="flex items-center justify-center gap-2 border-t border-border pt-5 text-sm"
        >
          {PORTAL_LINKS.filter((l) => l.portal !== portal).map((l, i) => (
            <span key={l.href} className="flex items-center gap-2">
              {i > 0 ? (
                <span className="text-muted" aria-hidden>
                  ·
                </span>
              ) : null}
              <Link href={l.href} className="font-medium text-primary hover:underline">
                {l.label}
              </Link>
            </span>
          ))}
        </nav>
      </form>
    </>
  );
}
