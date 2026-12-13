/**
 * Only our own scripts run (per-request nonce). Inline styles stay allowed because
 * components set computed widths and colours through style attributes.
 */
export function contentSecurityPolicy(
  nonce: string,
  {
    dev,
    apiUrl,
    paymentFrame = false,
  }: { dev: boolean; apiUrl: string | undefined; paymentFrame?: boolean },
): string {
  const api = apiUrl && URL.canParse(apiUrl) ? ` ${new URL(apiUrl).origin}` : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${api}`,
    "font-src 'self' data:",
    `connect-src 'self'${api}${dev ? ' ws:' : ''}`,
    // PayTR's frame moves on to the cardholder's bank for 3-D Secure, so the payment
    // page cannot name every host. No other page may embed anything.
    ...(paymentFrame ? ['frame-src https:'] : []),
    "object-src 'none'",
    "base-uri 'self'",
    // The payment page posts a signed order to the bank's own payment page (Garanti etc.).
    `form-action 'self'${paymentFrame ? ' https:' : ''}`,
    "frame-ancestors 'none'",
  ].join('; ');
}
