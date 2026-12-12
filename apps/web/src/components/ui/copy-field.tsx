'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Alert } from './alert';

/** One-time link shown after an invitation/reset (no email provider yet: OI-04). */
export function OneTimeLink({
  url,
  expiresAt,
  title,
  emailed = false,
}: {
  url: string;
  expiresAt: string;
  title: string;
  /** The link also went to the person by e-mail. */
  emailed?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="space-y-3">
      <Alert tone="success" title={title}>
        {emailed
          ? 'Bağlantı kişinin e-posta adresine gönderildi; ulaşmazsa aşağıdakini güvenli bir kanaldan iletin.'
          : 'Bağlantıyı kişiye güvenli bir kanaldan iletin.'}{' '}
        Bağlantı yalnızca bir kez kullanılabilir ve{' '}
        {new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(expiresAt),
        )}{' '}
        tarihine kadar geçerlidir. Bu pencere kapandıktan sonra tekrar gösterilmez.
      </Alert>
      <div className="flex gap-2">
        <input
          readOnly
          value={url}
          aria-label="Tek kullanımlık bağlantı"
          onFocus={(e) => e.currentTarget.select()}
          className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface-muted px-3 font-mono text-xs text-foreground"
        />
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:brightness-105"
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? 'Kopyalandı' : 'Kopyala'}
        </button>
      </div>
    </div>
  );
}

/** Read-only value with a copy button (links, tokens). */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex gap-2">
      <input
        readOnly
        value={value}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-muted px-3 font-mono text-xs text-foreground"
      />
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? 'Kopyalandı' : `${label} kopyala`}
        className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-foreground transition hover:bg-surface-muted"
      >
        {copied ? (
          <Check className="size-4 text-success" aria-hidden />
        ) : (
          <Copy className="size-4" aria-hidden />
        )}
      </button>
    </div>
  );
}
