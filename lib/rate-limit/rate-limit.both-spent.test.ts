import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const START = new Date('2026-11-07T10:00:00Z');
const NEXT_UTC_DAY = Date.parse('2026-11-08T00:00:00Z');
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const HOURLY_LIMIT = 8;
const DAILY_LIMIT = 20;

let callers = 0;
let caller = '' as RateLimitIdentifier;

vi.mock('@upstash/redis', async (importOriginal) => {
  const { Redis } = await importOriginal<typeof import('@upstash/redis')>();
  class ConnectedRedis extends Redis {
    static override fromEnv() {
      return redis as never;
    }
  }
  return { Redis: ConnectedRedis };
});

async function askLimiter() {
  const { getAskLimit } = await import('@/lib/rate-limit/rate-limit');
  return getAskLimit();
}

type Limiter = Awaited<ReturnType<typeof askLimiter>>;

async function spend(limiter: Limiter, requests: number): Promise<void> {
  for (let request = 0; request < requests; request += 1) {
    expect((await limiter.limit(caller)).success).toBe(true);
  }
}

async function spendBothWindows(limiter: Limiter): Promise<void> {
  const earlier = DAILY_LIMIT - HOURLY_LIMIT;
  await spend(limiter, HOURLY_LIMIT);
  vi.advanceTimersByTime(2 * HOUR_MS);
  await spend(limiter, earlier - HOURLY_LIMIT);
  vi.advanceTimersByTime(2 * HOUR_MS);
  await spend(limiter, HOURLY_LIMIT);
}

const STORES = [
  { store: 'the shared store', outage: () => undefined, dayEnds: NEXT_UTC_DAY },
  {
    store: 'the in-memory fallback',
    outage: () => redis.failCommand('eval', new Error('ERR down')),
    dayEnds: START.getTime() + DAY_MS,
  },
];

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  callers += 1;
  caller = `hashed-caller-${callers}` as RateLimitIdentifier;
  vi.useFakeTimers({ now: START });
  redis.recover();
  await redis.flushall();
  const { spyOnLog } = await import('@/tests/support/log');
  spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(STORES)('both ask windows used up, on $store', ({ outage, dayEnds }) => {
  it('reports the daily wait, so no earlier retry is promised', async () => {
    outage();
    const limiter = await askLimiter();
    await spendBothWindows(limiter);

    const refused = await limiter.limit(caller);
    const again = await limiter.limit(caller);

    expect(refused).toMatchObject({ success: false, reset: dayEnds });
    expect(again).toMatchObject({ success: false, reset: dayEnds, repeat: true });
  });

  it('reports the hourly wait while the day still has questions left', async () => {
    outage();
    const limiter = await askLimiter();
    await spend(limiter, HOURLY_LIMIT);

    const refused = await limiter.limit(caller);

    expect(refused).toMatchObject({ success: false, reset: START.getTime() + HOUR_MS });
  });
});

describe('the daily window cannot be read', () => {
  it('keeps the hourly refusal instead of admitting the request', async () => {
    const limiter = await askLimiter();
    await spendBothWindows(limiter);
    const runLoaded = redis.evalsha.bind(redis);
    vi.spyOn(redis, 'evalsha').mockImplementation(async (sha, keys, args) => {
      if (keys.some((key) => key.startsWith('rl:ask:day:'))) throw new Error('ERR down');
      return runLoaded(sha, keys, args);
    });

    const refused = await limiter.limit(caller);

    expect(refused.success).toBe(false);
  });
});
