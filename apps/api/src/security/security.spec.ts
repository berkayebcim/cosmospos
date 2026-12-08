import { describe, expect, it } from 'vitest';
import { EncryptionService } from './encryption.service.js';
import { hashSecret, needsRehash, verifySecret } from './password.js';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  totpAt,
  verifyTotp,
} from './totp.js';
import type { ApiEnv } from '../config/env.js';

describe('password hashing', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await hashSecret('correct horse battery staple');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifySecret(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifySecret(hash, 'wrong password!!')).toBe(false);
    expect(needsRehash(hash)).toBe(false);
  });

  it('uses a fresh salt per hash and rejects malformed hashes', async () => {
    const [a, b] = await Promise.all([hashSecret('same'), hashSecret('same')]);
    expect(a).not.toBe(b);
    expect(await verifySecret('plaintext', 'plaintext')).toBe(false);
  });
});

describe('TOTP (RFC 6238 test vectors, SHA-1)', () => {
  // RFC 6238 Appendix B secret "12345678901234567890" (ASCII), 8-digit codes
  // truncated to 6 digits here.
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('round-trips base32', () => {
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('matches the RFC vectors', () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAt(secret, Math.floor(1234567890 / 30))).toBe('005924');
  });

  it('accepts ±1 step and refuses replays', () => {
    const now = 1234567890_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, totpAt(secret, step), { now })).toBe(step);
    expect(verifyTotp(secret, totpAt(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(secret, totpAt(secret, step - 2), { now })).toBeNull();
    expect(verifyTotp(secret, totpAt(secret, step), { now, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(secret, 'abcdef', { now })).toBeNull();
  });

  it('generates distinct recovery codes', () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(normalizeRecoveryCode(codes[0]!.toUpperCase())).toHaveLength(10);
  });
});

describe('EncryptionService', () => {
  const svc = new EncryptionService({
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  } as ApiEnv);

  it('encrypts with a random IV and decrypts', () => {
    const a = svc.encrypt('secret', 'user:1');
    const b = svc.encrypt('secret', 'user:1');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(svc.decrypt(a, 'user:1')).toBe('secret');
  });

  it('fails on tampering or wrong associated data', () => {
    const a = svc.encrypt('secret', 'user:1');
    expect(() => svc.decrypt(a, 'user:2')).toThrow();
    a[a.length - 1] = a[a.length - 1]! ^ 1;
    expect(() => svc.decrypt(a, 'user:1')).toThrow();
  });
});
