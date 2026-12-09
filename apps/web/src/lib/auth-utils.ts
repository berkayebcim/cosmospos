import { isGuessablePassword } from '@cosmospos/validation';
/** Pure helpers shared by the auth pages (unit tested). */

/** Only same-origin relative paths are allowed as post-login redirects. */
export function safeNextPath(raw: string | null | undefined, fallback = '/app'): string {
  if (!raw) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  try {
    const url = new URL(raw, 'http://cosmospos.invalid');
    if (url.origin !== 'http://cosmospos.invalid') return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordCheck {
  id: 'length' | 'strong' | 'match' | 'max';
  label: string;
  ok: boolean;
}

/** Mirrors passwordSchema (@cosmospos/validation): length over complexity. */
export function passwordChecks(password: string, confirmation: string): PasswordCheck[] {
  return [
    {
      id: 'length',
      label: `En az ${MIN_PASSWORD_LENGTH} karakter`,
      ok: password.length >= MIN_PASSWORD_LENGTH,
    },
    {
      id: 'strong',
      label: 'Kolay tahmin edilen bir şifre değil',
      ok: password.length > 0 && !isGuessablePassword(password),
    },
    { id: 'max', label: 'En fazla 128 karakter', ok: password.length <= 128 },
    {
      id: 'match',
      label: 'Şifreler eşleşiyor',
      ok: password.length > 0 && password === confirmation,
    },
  ];
}

/** Reads `token` from a URL fragment like `#token=abc` (never sent to servers). */
export function tokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const token = params.get('token');
  return token && /^[A-Za-z0-9_-]{32,128}$/.test(token) ? token : null;
}

/** "Mozilla/5.0 (Windows NT 10.0; ...) Chrome/..." -> "Chrome · Windows" */
export function describeUserAgent(ua: string | null): string {
  if (!ua) return 'Bilinmeyen cihaz';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (!browser && !os) return ua.slice(0, 60);
  return [browser, os].filter(Boolean).join(' · ');
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}
