import { Logger } from '@nestjs/common';

export interface RateLimitHit {
  count: number;
  resetAt: number;
}

/** Fixed-window counter. Redis in production (shared across instances), memory in dev/tests. */
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<RateLimitHit>;
  close?(): Promise<void>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, RateLimitHit>();

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const now = Date.now();
    if (this.windows.size > 50_000) {
      for (const [k, v] of this.windows) if (v.resetAt <= now) this.windows.delete(k);
    }
    const current = this.windows.get(key);
    if (!current || current.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowMs };
      this.windows.set(key, fresh);
      return fresh;
    }
    current.count += 1;
    return current;
  }
}

/** Minimal surface of the `redis` client used here (keeps typing independent of RESP options). */
export interface RedisLike {
  multi(): {
    incr(key: string): RedisMulti;
  };
  quit(): Promise<unknown>;
}
interface RedisMulti {
  pExpire(key: string, ms: number, mode: 'NX'): RedisMulti;
  pTTL(key: string): RedisMulti;
  incr(key: string): RedisMulti;
  exec(): Promise<unknown[]>;
}

export class RedisRateLimitStore implements RateLimitStore {
  private readonly logger = new Logger(RedisRateLimitStore.name);

  constructor(private readonly client: RedisLike) {}

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const redisKey = `cosmospos:rl:${key}`;
    const results = await this.client
      .multi()
      .incr(redisKey)
      .pExpire(redisKey, windowMs, 'NX')
      .pTTL(redisKey)
      .exec();
    const count = Number(results[0]);
    const ttl = Number(results[2]);
    return { count, resetAt: Date.now() + (ttl > 0 ? ttl : windowMs) };
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch (err) {
      this.logger.warn(`Redis close failed: ${(err as Error).message}`);
    }
  }
}
