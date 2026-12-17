import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  vi.resetModules();
  mockFetch.mockReset();
  delete process.env.PSI_API_KEY;
});

const PSI_RESPONSE = {
  ok: true,
  json: async () => ({
    lighthouseResult: {
      categories: {
        performance: { score: 0.99 },
        accessibility: { score: 1 },
        'best-practices': { score: 0.95 },
        seo: { score: 1 },
      },
    },
  }),
};

describe('lighthouse scores fetch', () => {
  it('fetches once per cache miss with no next option', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(PSI_RESPONSE);
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await getScores('desktop');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]?.[1]).not.toHaveProperty('next');
  });

  it('fetches once per refresh with no next option', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(PSI_RESPONSE);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('mobile');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]?.[1]).not.toHaveProperty('next');
  });
});
