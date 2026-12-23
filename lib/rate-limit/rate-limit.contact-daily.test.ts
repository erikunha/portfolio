import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const DAILY_LIMIT = 10;
const WINDOW_LIMIT = 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SHARED_TIMEOUT_MS = 5_000;
const START = new Date('2026-12-12T01:00:00.000Z').getTime();
const DAILY_PREFIX = 'rl:contact:day:';
const CALLER = 'hashed-caller' as RateLimitIdentifier;

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  getRedis: () => redis,
}));

function breakDailyCounter(answer: () => Promise<never>) {
  for (const command of ['eval', 'evalsha'] as const) {
    const real = redis[command].bind(redis);
    vi.spyOn(redis, command).mockImplementation((script, keys, args) =>
      keys[0]?.startsWith(DAILY_PREFIX) ? answer() : real(script, keys, args),
    );
  }
}

const OUTAGES = [
  {
    outage: 'the store throws',
    break: () => redis.failCommand('eval', new Error('ERR down')),
    waitMs: 0,
    cause: 'Error',
  },
  {
    outage: 'the store times out',
    break: () => redis.hangCommand('eval'),
    waitMs: SHARED_TIMEOUT_MS,
    cause: 'timeout',
  },
  {
    outage: 'only the daily counter throws',
    break: () => breakDailyCounter(() => Promise.reject(new Error('ERR down'))),
    waitMs: 0,
    cause: 'Error',
  },
  {
    outage: 'only the daily counter times out',
    break: () => breakDailyCounter(() => new Promise<never>(() => undefined)),
    waitMs: SHARED_TIMEOUT_MS,
    cause: 'timeout',
  },
] as const;

let logs: LogSpy;

async function contactLimit() {
  const { getContactLimit } = await import('@/lib/rate-limit/rate-limit');
  return getContactLimit();
}

async function settle<T>(pending: Promise<T>, waitMs: number): Promise<T> {
  const [result] = await Promise.all([pending, vi.advanceTimersByTimeAsync(waitMs)]);
  return result;
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: START });
  redis.recover();
  await redis.flushall();
  const { spyOnLog } = await import('@/tests/support/log');
  logs = spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('contact daily cap during an outage', () => {
  it.each(OUTAGES)('still refuses the 11th message when $outage', async (outage) => {
    outage.break();
    const limiter = await contactLimit();
    for (let index = 0; index < DAILY_LIMIT; index += 1) {
      vi.setSystemTime(START + index * HOUR_MS);
      expect((await settle(limiter.limit(CALLER), outage.waitMs)).success).toBe(true);
    }
    vi.setSystemTime(START + DAILY_LIMIT * HOUR_MS);

    const refused = await settle(limiter.limit(CALLER), outage.waitMs);

    expect(refused.success).toBe(false);
    expect(refused.reset).toBe(START + outage.waitMs + DAY_MS);
    expect(logs.error).toHaveBeenCalledWith(
      'rate-limit shared store unavailable, using in-memory fallback',
      { limiter: 'contact', cause: outage.cause },
    );
  });

  it('does not count a message the 10 minute window refused', async () => {
    redis.failCommand('eval', new Error('ERR down'));
    const limiter = await contactLimit();
    for (let index = 0; index < DAILY_LIMIT; index += 1) {
      expect((await limiter.limit(CALLER)).success).toBe(index < WINDOW_LIMIT);
    }

    for (let index = WINDOW_LIMIT; index < DAILY_LIMIT; index += 1) {
      vi.setSystemTime(START + index * HOUR_MS);
      expect((await limiter.limit(CALLER)).success).toBe(true);
    }
  });
});
