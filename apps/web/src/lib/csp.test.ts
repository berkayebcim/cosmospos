import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';

describe('contentSecurityPolicy', () => {
  it('allows only nonce scripts and the API origin in production', () => {
    const csp = contentSecurityPolicy('abc', {
      dev: false,
      apiUrl: 'https://api.example.com/api/v1',
    });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic';");
    expect(csp).toContain("connect-src 'self' https://api.example.com;");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("frame-ancestors 'none'");
  });
  it('lets only the payment page embed frames and post to a bank', () => {
    const base = { dev: false, apiUrl: undefined };
    expect(contentSecurityPolicy('abc', base)).not.toContain('frame-src');
    expect(contentSecurityPolicy('abc', base)).toContain("form-action 'self';");
    const pay = contentSecurityPolicy('abc', { ...base, paymentFrame: true });
    expect(pay).toContain('frame-src https:;');
    expect(pay).toContain("form-action 'self' https:;");
  });
  it('ignores an invalid API address', () => {
    expect(contentSecurityPolicy('abc', { dev: false, apiUrl: 'x; script-src *' })).toContain(
      "connect-src 'self';",
    );
  });
});
