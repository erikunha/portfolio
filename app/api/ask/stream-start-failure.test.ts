import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { getBudgetKey, getDailyBudgetKey } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { askRequest } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('@/features/ask/server/model', () => ({
  ASK_MODEL: { specificationVersion: 'v1', provider: 'test', modelId: 'unsupported' },
}));
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const NOW = new Date('2026-11-07T10:00:00Z');
const RESERVED_COST = askReservationCost(ASK_MAX_OUTPUT_TOKENS);
const PRIOR_MONTH_SPEND = 200;
const PRIOR_DAY_SPEND = 100;
let logs: LogSpy;

describe('/api/ask when the model call cannot start', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    redis.recover();
    await redis.flushall();
    await redis.set(getBudgetKey(), PRIOR_MONTH_SPEND);
    await redis.set(getDailyBudgetKey(), PRIOR_DAY_SPEND);
    redis.clearCalls();
    logs = spyOnLog();
    afterMock.mockClear();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('gives the whole reservation back and answers with a typed error instead of leaking the budget', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?', locale: 'pt' }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: askErrors.pt.interrupted });
    expect(logs.error).toHaveBeenCalledWith(
      'ask stream could not start',
      expect.objectContaining({
        error: {
          name: 'AI_UnsupportedModelVersionError',
          message: expect.stringContaining(
            'Unsupported model version v1 for provider "test" and model "unsupported"',
          ),
        },
      }),
    );
    expect(redis.callsOf('incrby').map(({ args }) => args)).toEqual([
      [getBudgetKey(), RESERVED_COST],
      [getDailyBudgetKey(), RESERVED_COST],
    ]);
    expect(redis.callsOf('decrby').map(({ args }) => args)).toEqual([
      [getBudgetKey(), RESERVED_COST],
      [getDailyBudgetKey(), RESERVED_COST],
    ]);
    expect(await redis.get(getBudgetKey())).toBe(PRIOR_MONTH_SPEND);
    expect(await redis.get(getDailyBudgetKey())).toBe(PRIOR_DAY_SPEND);
    expect(afterMock).not.toHaveBeenCalled();
  });
});
