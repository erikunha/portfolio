import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fromEnv = vi.fn((_config?: unknown) => ({ get: vi.fn(async () => 'live') }));

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv } }));
vi.mock('@upstash/ratelimit', () => {
  function Ratelimit(this: object, opts: unknown) {
    Object.assign(this, opts);
  }
  Ratelimit.slidingWindow = vi.fn(() => ({}));
  return { Ratelimit };
});
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

const MAX_RETRY_BACKOFF_MS = 100;

describe('getRedis client', () => {
  beforeEach(() => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.resetModules();
    fromEnv.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('bounds the client retry so an outage cannot stall a render', async () => {
    const { getRedis } = await import('@/lib/redis/redis');
    getRedis();
    const config = fromEnv.mock.calls[0]?.[0] as {
      retry: { retries: number; backoff: (count: number) => number };
    };
    expect(config.retry.retries).toBe(1);
    expect(config.retry.backoff(0)).toBeLessThanOrEqual(MAX_RETRY_BACKOFF_MS);
    expect(config.retry.backoff(5)).toBeLessThanOrEqual(MAX_RETRY_BACKOFF_MS);
  });

  it('builds the client once', async () => {
    const { getRedis } = await import('@/lib/redis/redis');
    expect(getRedis()).toBe(getRedis());
    expect(fromEnv).toHaveBeenCalledTimes(1);
  });
});
