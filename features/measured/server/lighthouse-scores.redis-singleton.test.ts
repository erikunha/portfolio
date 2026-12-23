import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

describe('Redis singleton: lighthouse-scores reuses the shared client', () => {
  beforeEach(async () => {
    vi.resetModules();
    redis.recover();
    await redis.flushall();
    (await import('@/tests/support/log')).spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('getScores reads the cache via the shared getRedis() singleton', async () => {
    const prevKey = process.env.PSI_API_KEY;
    delete process.env.PSI_API_KEY;
    const fetchMock = vi.fn(() => Promise.reject(new Error('no network in this test')));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const { getScores } = await import('@/features/measured/server/lighthouse-scores');
      const { LIGHTHOUSE_FALLBACK } = await import('@/features/measured/server/lighthouse-scores');

      expect(await getScores()).toEqual(LIGHTHOUSE_FALLBACK);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      if (prevKey === undefined) delete process.env.PSI_API_KEY;
      else process.env.PSI_API_KEY = prevKey;
    }
  });

  it('a cached value short-circuits and is returned as-is from the shared client', async () => {
    const cached = {
      performance: 99,
      accessibility: 100,
      bestPractices: 97,
      seo: 100,
      fetchedAt: '2026-05-20T00:00:00.000Z',
    };
    await redis.set('lh:scores:desktop', cached);

    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await getScores();

    expect(result).toEqual(cached);
  });
});
