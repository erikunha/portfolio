import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { readDigestDay } from './digest-store';

const DAY = '2026-11-17';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

describe('readDigestDay report caps', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    [[], []],
    [['errcap'], ['client']],
    [['errcapsrv'], ['server']],
    [
      ['errcap', 'errcapsrv'],
      ['client', 'server'],
    ],
  ])('reads the markers %j of the day as the capped sources %j', async (prefixes, sources) => {
    for (const prefix of prefixes) await redis.set(`${prefix}:${DAY}`, 1);

    expect((await readDigestDay(DAY)).cappedSources).toEqual(sources);
  });
});
