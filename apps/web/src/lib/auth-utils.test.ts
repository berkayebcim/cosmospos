import { describe, expect, it } from 'vitest';
import { describeUserAgent, passwordChecks, safeNextPath, tokenFromHash } from './auth-utils';

describe('safeNextPath', () => {
  it('keeps same-origin relative paths', () => {
    expect(safeNextPath('/account?tab=security')).toBe('/account?tab=security');
  });
  it('rejects open redirects', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
      '',
    ]) {
      expect(safeNextPath(bad)).toBe('/account');
    }
  });
});

describe('passwordChecks', () => {
  it('requires length and confirmation', () => {
    const weak = passwordChecks('short', 'short');
    expect(weak.find((c) => c.id === 'length')!.ok).toBe(false);
    const mismatch = passwordChecks('long-enough-pass', 'different-pass!!');
    expect(mismatch.find((c) => c.id === 'match')!.ok).toBe(false);
    expect(passwordChecks('long-enough-pass', 'long-enough-pass').every((c) => c.ok)).toBe(true);
  });
});

describe('tokenFromHash', () => {
  it('reads a well-formed token from the fragment only', () => {
    const token = 'a'.repeat(43);
    expect(tokenFromHash(`#token=${token}`)).toBe(token);
    expect(tokenFromHash('#token=<script>')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });
});

describe('describeUserAgent', () => {
  it('summarizes common browsers', () => {
    expect(
      describeUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
      ),
    ).toBe('Chrome · Windows');
    expect(describeUserAgent(null)).toBe('Bilinmeyen cihaz');
  });
});
