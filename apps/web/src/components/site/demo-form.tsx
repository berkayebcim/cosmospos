'use client';

import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiBaseUrl } from '../../lib/api';
import { Button } from '../ui/button';
import { Checkbox, FormField, Input, Textarea } from '../ui/form';

type Errors = Record<string, string>;

/** Demo request form: stored in demo_requests and followed up from the platform panel. */
export function DemoForm() {
  const [form, setForm] = useState({
    fullName: '',
    companyName: '',
    email: '',
    phone: '',
    branchCount: '',
    message: '',
    website: '',
  });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFailure(null);
    try {
      const res = await fetch(`${apiBaseUrl()}/public/demo-requests`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          fullName: form.fullName,
          companyName: form.companyName,
          email: form.email,
          phone: form.phone || null,
          branchCount: form.branchCount ? Number(form.branchCount) : null,
          message: form.message || null,
          kvkkConsent: consent,
          website: form.website || undefined,
        }),
      });
      if (res.ok) {
        setDone(true);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        details?: { path?: string; message?: string }[];
      };
      const fe: Errors = {};
      for (const d of body.details ?? [])
        if (d.path && d.message && !fe[d.path]) fe[d.path] = d.message;
      setErrors(fe);
      setFailure(
        res.status === 429
          ? 'Çok fazla deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.'
          : Object.keys(fe).length
            ? 'Lütfen işaretli alanları düzeltin.'
            : (body.message ?? 'Talep gönderilemedi.'),
      );
    } catch {
      setFailure('Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div
        role="status"
        className="rounded-card-lg border border-border bg-background p-8 text-center"
      >
        <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden />
        <h3 className="mt-4 text-lg font-semibold">Talebiniz alındı</h3>
        <p className="mt-2 text-sm text-muted">En kısa sürede sizinle iletişime geçeceğiz.</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid gap-4 rounded-card-lg border border-border bg-background p-6 sm:grid-cols-2"
    >
      <FormField label="Ad soyad" required error={errors.fullName}>
        <Input
          autoComplete="name"
          maxLength={120}
          value={form.fullName}
          onChange={set('fullName')}
        />
      </FormField>
      <FormField label="İşletme adı" required error={errors.companyName}>
        <Input
          autoComplete="organization"
          maxLength={160}
          value={form.companyName}
          onChange={set('companyName')}
        />
      </FormField>
      <FormField label="E-posta" required error={errors.email}>
        <Input
          type="email"
          autoComplete="email"
          maxLength={254}
          value={form.email}
          onChange={set('email')}
        />
      </FormField>
      <FormField label="Telefon" optional error={errors.phone}>
        <Input
          type="tel"
          autoComplete="tel"
          maxLength={32}
          value={form.phone}
          onChange={set('phone')}
        />
      </FormField>
      <FormField label="Şube sayısı" optional error={errors.branchCount}>
        <Input
          inputMode="numeric"
          maxLength={3}
          value={form.branchCount}
          onChange={set('branchCount')}
        />
      </FormField>
      {/* Honeypot: invisible to people and screen readers. */}
      <div aria-hidden className="absolute -left-[9999px] size-px overflow-hidden">
        <label>
          Web sitesi
          <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
        </label>
      </div>
      <div className="sm:col-span-2">
        <FormField label="Mesajınız" optional error={errors.message}>
          <Textarea rows={3} maxLength={2000} value={form.message} onChange={set('message')} />
        </FormField>
      </div>
      <div className="sm:col-span-2">
        <Checkbox
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          label={
            <>
              Kişisel verilerimin demo talebimin yanıtlanması amacıyla işlenmesine ilişkin{' '}
              <Link
                href="/kvkk"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                aydınlatma metnini
              </Link>{' '}
              okudum.
            </>
          }
        />
        {errors.kvkkConsent ? (
          <p className="mt-1 text-xs text-danger">{errors.kvkkConsent}</p>
        ) : null}
      </div>
      {failure ? (
        <p role="alert" className="text-sm text-danger sm:col-span-2">
          {failure}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" loading={busy} className="w-full sm:w-auto">
          Demo talep et
        </Button>
      </div>
    </form>
  );
}
