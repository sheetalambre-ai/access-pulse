import type { preHandlerHookHandler } from 'fastify';
import { env } from '../config/env.js';

export interface RateLimiterOptions {
  max: number;
  windowMs: number;
  keyPrefix: string;
  forceInTest?: boolean;
}

/**
 * In-memory sliding-window rate limiter preHandler.
 * Automatically skipped during NODE_ENV=test unless forceInTest is true.
 */
export function createRateLimiter(options: RateLimiterOptions): preHandlerHookHandler {
  const { max, windowMs, keyPrefix, forceInTest = false } = options;
  const buckets = new Map<string, number[]>();
  let callsSinceCleanup = 0;

  const pruneStaleEntries = (cutoffMs: number) => {
    for (const [key, timestamps] of buckets.entries()) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= cutoffMs) {
        buckets.delete(key);
      }
    }
  };

  return async (req, reply) => {
    if (env.NODE_ENV === 'test' && !forceInTest) {
      return;
    }

    const now = Date.now();
    const cutoff = now - windowMs;
    callsSinceCleanup += 1;

    if (callsSinceCleanup >= 100 || buckets.size > 500) {
      pruneStaleEntries(cutoff);
      callsSinceCleanup = 0;
    }

    const ip = req.ip || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const existing = buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= max) {
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      buckets.set(key, active);
      return reply
        .code(429)
        .header('Retry-After', String(retryAfterSeconds))
        .send({
          error: 'Too many requests. Please wait a moment and try again.',
          code: 'RATE_LIMIT_EXCEEDED',
        });
    }

    active.push(now);
    buckets.set(key, active);
  };
}
