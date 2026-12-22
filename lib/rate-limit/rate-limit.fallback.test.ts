import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const SHARED_TIMEOUT_MS = 5_000;
const START = new Date('2026-11-07T10:00:00Z');
const FALLBACK_MAX_KEYS = 5_000;
const CALLER = 'hashed-caller' as RateLimitIdentifier;
const OTHER_CALLER = 'hashed-other-caller' as RateLimitIdentifier;

vi.mock('@upstash/redis', async (importOriginal) => {
  const { Redis } = await importOriginal<typeof import('@upstash/redis')>();
  class ConnectedRedis extends Redis {
    static override fromEnv() {
      return redis as never;
    }
  }
  return { Redis: ConnectedRedis };
});

const LIMITED = [
  { name: 'contact', getter: 'getContactLimit', limit: 3, windowMs: 600_000 },
  { name: 'ask', getter: 'getAskLimit', limit: 8, windowMs: 3_600_000 },
] as const;

const OUTAGES = [
  {
    outage: 'throws',
    break: () => redis.failCommand('eval', new Error(`ERR down, command was: ${CALLER}`)),
    waitMs: 0,
    cause: 'Error',
  },
  {
    outage: 'times out',
    break: () => redis.hangCommand('eval'),
    waitMs: SHARED_TIMEOUT_MS,
    cause: 'timeout',
  },
] as const;

let logs: LogSpy;

async function limiterOf(getter: (typeof LIMITED)[number]['getter']) {
  const rateLimit = await import('@/lib/rate-limit/rate-limit');
  return rateLimit[getter]();
}

async function settle<T>(pending: Promise<T>, waitMs: number): Promise<T> {
  const [result] = await Promise.all([pending, vi.advanceTimersByTimeAsync(waitMs)]);
  return result;
}

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  vi.resetModules();
  vi.useFakeTimers({ now: START });
  redis.recover();
  await redis.flushall();
  const { spyOnLog } = await import('@/tests/support/log');
  logs = spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(LIMITED)('$name limiter', ({ name, getter, limit, windowMs }) => {
  it.each(OUTAGES)(
    'refuses request N+1 per caller when the shared limiter $outage',
    async (outage) => {
      outage.break();
      const limiter = await limiterOf(getter);
      const first = await settle(limiter.limit(CALLER), outage.waitMs);
      const firstAcceptedAt = Date.now();
      for (let request = 1; request < limit; request += 1) {
        expect((await settle(limiter.limit(CALLER), outage.waitMs)).success).toBe(true);
      }

      const refused = await settle(limiter.limit(CALLER), outage.waitMs);
      const other = await settle(limiter.limit(OTHER_CALLER), outage.waitMs);

      expect(first.success).toBe(true);
      expect(redis.callsOf('eval').length).toBeGreaterThan(0);
      expect(refused).toEqual({ success: false, reset: firstAcceptedAt + windowMs });
      expect(other.success).toBe(true);
    },
  );

  it.each(OUTAGES)(
    'logs one line per fallback, with no address or key, when the shared limiter $outage',
    async (outage) => {
      outage.break();
      const limiter = await limiterOf(getter);

      await settle(limiter.limit(CALLER), outage.waitMs);

      expect(logs.error.mock.calls).toEqual([
        [
          'rate-limit shared store unavailable, using in-memory fallback',
          { limiter: name, cause: outage.cause },
        ],
      ]);
      expect(logs.warn).not.toHaveBeenCalled();
    },
  );

  it('refuses request N+1 when the store client cannot be built', async () => {
    const { Redis } = await import('@upstash/redis');
    vi.spyOn(Redis, 'fromEnv').mockImplementation(() => {
      throw new TypeError('Invalid URL');
    });
    const limiter = await limiterOf(getter);
    for (let request = 0; request < limit; request += 1) {
      expect((await limiter.limit(CALLER)).success).toBe(true);
    }

    expect((await limiter.limit(CALLER)).success).toBe(false);
  });

  it('keeps the shared decision while the store answers', async () => {
    const bucket = Math.floor(Date.now() / windowMs);
    await redis.set(`rl:${name}:${CALLER}:${bucket}`, limit);
    const limiter = await limiterOf(getter);

    expect((await limiter.limit(CALLER)).success).toBe(false);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('still throws without Redis credentials, so the caller fails open', async () => {
    for (const variable of [
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN',
      'KV_REST_API_URL',
      'KV_REST_API_TOKEN',
    ]) {
      vi.stubEnv(variable, '');
    }
    const limiter = await limiterOf(getter);
    const { isRedisNotConfigured } = await import('@/lib/redis/redis');

    for (let request = 0; request <= limit; request += 1) {
      await expect(limiter.limit(CALLER)).rejects.toSatisfy(isRedisNotConfigured);
    }
    expect(logs.error).not.toHaveBeenCalled();
  });
});

describe('fallback key bound', () => {
  it.each([
    { others: FALLBACK_MAX_KEYS - 1, callerAllowedAgain: false },
    { others: FALLBACK_MAX_KEYS, callerAllowedAgain: true },
  ])('after $others other callers', async ({ others, callerAllowedAgain }) => {
    redis.failCommand('eval', new Error('store unavailable'));
    const limiter = await limiterOf('getContactLimit');
    for (let request = 0; request < 3; request += 1) await limiter.limit(CALLER);
    for (let other = 0; other < others; other += 1) {
      await limiter.limit(`caller-${other}` as RateLimitIdentifier);
    }

    expect((await limiter.limit(CALLER)).success).toBe(callerAllowedAgain);
  });
});
