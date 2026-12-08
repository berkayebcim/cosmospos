import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createClient } from 'redis';
import { API_ENV, type ApiEnv } from '../config/env.js';
import { RATE_LIMIT_STORE } from './rate-limit.constants.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import {
  MemoryRateLimitStore,
  RedisRateLimitStore,
  type RateLimitStore,
  type RedisLike,
} from './rate-limit.store.js';

@Global()
@Module({
  providers: [
    {
      provide: RATE_LIMIT_STORE,
      inject: [API_ENV],
      useFactory: async (env: ApiEnv): Promise<RateLimitStore> => {
        const logger = new Logger('RateLimit');
        if (!env.REDIS_URL) return new MemoryRateLimitStore();
        const client = createClient({
          url: env.REDIS_URL,
          socket: {
            connectTimeout: 3000,
            // Give up after a few attempts during boot; reconnect later with backoff.
            reconnectStrategy: (retries: number) => Math.min(retries * 200, 5000),
          },
        });
        let lastError = '';
        client.on('error', (err: Error) => {
          const message = err.message || err.name;
          if (message !== lastError) logger.error(`Redis error: ${message}`);
          lastError = message;
        });
        try {
          await Promise.race([
            client.connect(),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('Redis connection timed out')), 5000),
            ),
          ]);
          return new RedisRateLimitStore(client as unknown as RedisLike);
        } catch (err) {
          client.destroy();
          // Production must share counters across instances: refuse to start.
          if (env.NODE_ENV === 'production') throw err;
          logger.warn(
            `Redis unavailable (${(err as Error).message}); using the in-memory rate limiter (development only).`,
          );
          return new MemoryRateLimitStore();
        }
      },
    },
    RateLimitGuard,
  ],
  exports: [RATE_LIMIT_STORE, RateLimitGuard],
})
export class RateLimitModule implements OnApplicationShutdown {
  constructor(@Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore) {}

  async onApplicationShutdown(): Promise<void> {
    await this.store.close?.();
  }
}
