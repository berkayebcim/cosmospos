import { createHash, randomBytes } from 'node:crypto';

/** URL-safe random token (default 256 bits). Only its hash is persisted. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
