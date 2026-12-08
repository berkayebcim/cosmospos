import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { API_ENV, type ApiEnv } from '../config/env.js';

const VERSION = 1;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * AES-256-GCM for secrets that must be recoverable (TOTP seeds, integration
 * credentials). Layout: version(1) | iv(12) | tag(16) | ciphertext.
 * The key comes from DATA_ENCRYPTION_KEY and is never stored in the database.
 */
@Injectable()
export class EncryptionService {
  private readonly key: Buffer;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.key = Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64');
  }

  encrypt(plain: string, associatedData?: string): Uint8Array<ArrayBuffer> {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    if (associatedData) cipher.setAAD(Buffer.from(associatedData, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const out = Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]);
    // Copy into a plain ArrayBuffer-backed array (what Prisma's Bytes type expects).
    return new Uint8Array(out);
  }

  decrypt(payload: Uint8Array, associatedData?: string): string {
    const buf = Buffer.from(payload);
    if (buf[0] !== VERSION) throw new Error('Unsupported ciphertext version');
    const iv = buf.subarray(1, 1 + IV_LENGTH);
    const tag = buf.subarray(1 + IV_LENGTH, 1 + IV_LENGTH + TAG_LENGTH);
    const data = buf.subarray(1 + IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    if (associatedData) decipher.setAAD(Buffer.from(associatedData, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  }
}
