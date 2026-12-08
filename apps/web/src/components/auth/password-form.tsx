'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { passwordChecks } from '../../lib/auth-utils';
import { Button } from '../ui/button';
import { PasswordField } from '../ui/field';

/** New password + confirmation with live policy feedback. */
export function NewPasswordForm({
  submitLabel,
  busy,
  onSubmit,
  before,
}: {
  submitLabel: string;
  busy: boolean;
  onSubmit: (password: string) => void;
  before?: ReactNode;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const checks = passwordChecks(password, confirmation);
  const valid = checks.every((c) => c.ok);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) onSubmit(password);
  };

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      {before}
      <PasswordField
        label="Yeni şifre"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        autoFocus
      />
      <PasswordField
        label="Yeni şifre (tekrar)"
        autoComplete="new-password"
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
        required
      />
      <ul className="space-y-1.5 text-sm" aria-live="polite">
        {checks.map((c) => (
          <li
            key={c.id}
            className={`flex items-center gap-2 ${c.ok ? 'text-success' : 'text-muted'}`}
          >
            <span
              aria-hidden
              className={`grid size-4 place-items-center rounded-full text-[10px] ${c.ok ? 'bg-success/15' : 'bg-surface-muted'}`}
            >
              {c.ok ? '✓' : '•'}
            </span>
            {c.label}
            <span className="sr-only">{c.ok ? ' (karşılandı)' : ' (karşılanmadı)'}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        Uzun ve size özel bir parola cümlesi en güvenli seçimdir. Başka sitelerde kullandığınız
        şifreleri kullanmayın.
      </p>
      <Button type="submit" block size="lg" loading={busy} disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
  );
}
