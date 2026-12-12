import { Inject, Injectable } from '@nestjs/common';
import type { TokenLinkResponse } from '@cosmospos/types';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { AuthTokenType } from '../generated/prisma/client.js';
import type { Tx } from '../prisma/prisma.service.js';
import { generateToken, sha256Hex } from '../security/tokens.js';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_TOKEN_ATTEMPTS = 5;

const PATHS: Partial<Record<AuthTokenType, string>> = {
  invitation: '/accept-invite',
  password_reset: '/reset-password',
};

/**
 * Single-use tokens. Only the SHA-256 hash is stored. Links carry the token in
 * the URL fragment (#token=...) so it never reaches server or proxy logs.
 *
 * Links are returned to the administrator who issued them; when an SMTP server is configured
 * (MailService) the person also receives them by e-mail.
 */
@Injectable()
export class TokenLinkService {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  async issue(
    tx: Tx,
    input: { userId: string; type: AuthTokenType; ttlMs: number; createdById?: string | null },
  ): Promise<{ token: string; expiresAt: Date }> {
    // Older unused tokens of the same type stop working.
    await tx.authToken.updateMany({
      where: { userId: input.userId, type: input.type, usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = generateToken();
    const expiresAt = new Date(Date.now() + input.ttlMs);
    await tx.authToken.create({
      data: {
        userId: input.userId,
        type: input.type,
        tokenHash: sha256Hex(token),
        expiresAt,
        createdById: input.createdById ?? null,
      },
    });
    return { token, expiresAt };
  }

  async issueLink(
    tx: Tx,
    input: { userId: string; type: 'invitation' | 'password_reset'; createdById?: string | null },
  ): Promise<TokenLinkResponse> {
    const ttlMs = input.type === 'invitation' ? INVITATION_TTL_MS : PASSWORD_RESET_TTL_MS;
    const { token, expiresAt } = await this.issue(tx, { ...input, ttlMs });
    const base = this.env.APP_PUBLIC_URL.replace(/\/+$/, '');
    return {
      url: `${base}${PATHS[input.type]}#token=${token}`,
      expiresAt: expiresAt.toISOString(),
      emailed: false,
    };
  }

  /** Finds a usable token (unused, unexpired, attempts left) of the given type. */
  findValid(tx: Tx, token: string, type: AuthTokenType) {
    return tx.authToken.findFirst({
      where: {
        tokenHash: sha256Hex(token),
        type,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: MAX_TOKEN_ATTEMPTS },
      },
      include: { user: { include: { tenant: true } } },
    });
  }

  async consume(tx: Tx, id: string): Promise<boolean> {
    const result = await tx.authToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return result.count === 1;
  }
}
