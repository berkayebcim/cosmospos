/**
 * Only our own scripts run (per-request nonce). Inline styles stay allowed because
 * components set computed widths and colours through style attributes.
 */
export function contentSecurityPolicy(
  nonce: string,
  { dev, apiUrl }: { dev: boolean; apiUrl: string | undefined },
): string {
  const api = apiUrl && URL.canParse(apiUrl) ? ` ${new URL(apiUrl).origin}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${api}`,
    "font-src 'self' data:",
    `connect-src 'self'${api}${dev ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
