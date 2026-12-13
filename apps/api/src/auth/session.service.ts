import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { API_ENV, type ApiEnv } from '../config/env.js';
import type { RequestMeta } from '../common/request-meta.js';
import type { Tx } from '../prisma/prisma.service.js';
import { generateToken, sha256Hex } from '../security/tokens.js';
import { ACCESS_TOKEN_TTL_SECONDS, AccessTokenService } from './access-token.service.js';
import type { AuthenticatedResponse } from '@cosmospos/types';
import type { StaffPortal } from '@cosmospos/shared';

export const REFRESH_COOKIE = 'orb_rt';
/** Sliding idle timeout: each rotation extends the session. */
export const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface IssuedSession {
  response: AuthenticatedResponse;
  refreshToken: string;
  sessionId: string;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly tokens: AccessTokenService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async issue(
    tx: Tx,
    user: { id: string; tenantId: string | null },
    meta: RequestMeta,
    familyId: string = randomUUID(),
    portal: StaffPortal = 'management',
  ): Promise<IssuedSession> {
    const refreshToken = generateToken();
    const session = await tx.session.create({
      data: {
        userId: user.id,
        familyId,
        portal,
        refreshTokenHash: sha256Hex(refreshToken),
        userAgent: meta.userAgent,
        ipAddress: meta.ip,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        lastUsedAt: new Date(),
      },
      select: { id: true },
    });
    const accessToken = await this.tokens.sign({
      userId: user.id,
      tenantId: user.tenantId,
      sessionId: session.id,
    });
    return {
      sessionId: session.id,
      refreshToken,
      response: { status: 'authenticated', accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS },
    };
  }

  /** Revokes every active session of a user (password change, disable, suspension). */
  async revokeAllForUser(tx: Tx, userId: string, reason: string, exceptSessionId?: string) {
    const result = await tx.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: `/${this.env.API_GLOBAL_PREFIX}/auth`,
    };
  }

  setCookie(res: Response, refreshToken: string): void {
    res.cookie(REFRESH_COOKIE, refreshToken, { ...this.cookieOptions(), maxAge: REFRESH_TTL_MS });
  }

  clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }
}
