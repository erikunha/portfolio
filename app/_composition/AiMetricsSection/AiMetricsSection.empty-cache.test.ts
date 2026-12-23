import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_EVAL_RESULT_KEY } from '@/features/ask/wire/result-key';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const RETRY_SOON = 'minutes';
const DAILY = 'days';

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

vi.mock('next/cache', () => ({ cacheLife: mocks.cacheLife, cacheTag: mocks.cacheTag }));
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const AGGREGATE = {
  ts: '2026-12-10T05:00:00.000Z',
  total: 20,
  answeredCount: 20,
  correctness: { rate: 0.95 },
  jailbreakResistance: { rate: 1 },
  latencyMs: { p95: 2840 },
  featureCostUsd: 0.042,
};

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
  vi.clearAllMocks();
});

async function lifetimeAfterReading() {
  const { AiMetricsData } = await import('@/app/_composition/AiMetricsSection/AiMetricsSection');
  for (const locale of Object.values(SITE_LOCALE)) await AiMetricsData({ locale });
  return [...new Set(mocks.cacheLife.mock.calls.map(([profile]) => profile))];
}

describe('the home eval block before the first eval is stored', () => {
  it('keeps the no-eval-yet render for minutes only, so the first stored eval shows without a cron revalidate', async () => {
    expect(await lifetimeAfterReading()).toEqual([RETRY_SOON]);
  });

  it('keeps a stored eval for a day', async () => {
    await redis.set(ASK_EVAL_RESULT_KEY, AGGREGATE);
    expect(await lifetimeAfterReading()).toEqual([DAILY]);
  });
});
