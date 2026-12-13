import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { API_ENV, type ApiEnv } from '../config/env.js';
import { RATE_LIMIT_STORE } from './rate-limit.constants.js';
import type { RateLimitStore } from './rate-limit.store.js';

export interface RateLimitRule {
  name: string;
  limit: number;
  windowMs: number;
  /**
   * ip: per client IP; ip-email: per IP + submitted email (login);
   * ip-token: per IP + `:token` in the path (one table's QR or one screen);
   * client: per IP + session token, or + path token, or the IP alone.
   * Guests and staff of a restaurant share one Wi-Fi address, so per-IP limits
   * alone would lock out a busy restaurant.
   */
  by: 'ip' | 'ip-email' | 'ip-token' | 'client';
}

const RULES = 'cosmospos:rateLimits';
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RULES, rules);

/**
 * Global per-IP and per-client limits plus stricter per-route rules (login, token endpoints).
 * If the store is unavailable the request is allowed and the error logged:
 * account lockout still protects credentials, and an outage of Redis must
 * not take down sign-in.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const rules: RateLimitRule[] = [
      { name: 'global', limit: this.env.RATE_LIMIT_IP_PER_MINUTE, windowMs: 60_000, by: 'ip' },
      {
        name: 'client',
        limit: this.env.RATE_LIMIT_GLOBAL_PER_MINUTE,
        windowMs: 60_000,
        by: 'client',
      },
      ...(this.reflector.getAllAndOverride<RateLimitRule[]>(RULES, [
        context.getHandler(),
        context.getClass(),
      ]) ?? []),
    ];
    const ip = req.ip ?? 'unknown';
    for (const rule of rules) {
      let key = `${rule.name}:${ip}`;
      if (rule.by === 'ip-email') {
        // Login sends `login` (e-mail or username); older clients and the reset form send `email`.
        const body = req.body as { login?: unknown; email?: unknown } | undefined;
        const email = body?.login ?? body?.email;
        key += `:${typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '-'}`;
      } else if (rule.by !== 'ip') {
        const bearer = rule.by === 'client' ? req.headers.authorization : undefined;
        const secret = bearer ?? (req.params as { token?: unknown } | undefined)?.token;
        // Hashed: session and QR tokens must not sit in the limiter store.
        if (typeof secret === 'string') {
          key += `:${createHash('sha256').update(secret).digest('base64url').slice(0, 22)}`;
        }
      }
      let hit;
      try {
        hit = await this.store.hit(key, rule.windowMs);
      } catch (err) {
        this.logger.error(`Rate limit store failed: ${(err as Error).message}`);
        return true;
      }
      if (hit.count > rule.limit) {
        res.setHeader('Retry-After', Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 1000)));
        throw new HttpException(
          'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyin.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    return true;
  }
}
