// @vitest-environment node

import { Ratelimit } from '@upstash/ratelimit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogSpy } from '@/tests/support/log';

const ENV_NAMES = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
] as const;

async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  throw new Error('expected the call to reject');
}

describe('isRedisNotConfigured against a real unconfigured client', () => {
  beforeEach(() => {
    vi.resetModules();
    for (const name of ENV_NAMES) vi.stubEnv(name, '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['set', async (r: import('@upstash/redis').Redis) => r.set('k', 'v')],
    [
      'pipeline().exec()',
      async (r: import('@upstash/redis').Redis) => r.pipeline().incr('k').exec(),
    ],
    ['multi().exec()', async (r: import('@upstash/redis').Redis) => r.multi().set('k', 'v').exec()],
    [
      'Ratelimit.limit',
      async (r: import('@upstash/redis').Redis) =>
        new Ratelimit({ redis: r, limiter: Ratelimit.slidingWindow(1, '1 h') }).limit('id'),
    ],
  ])('is true for a %s rejection', async (_name, run) => {
    const { getRedis, isRedisNotConfigured } = await import('@/lib/redis/redis');
    const err = await rejection(() => run(getRedis()));
    expect(isRedisNotConfigured(err)).toBe(true);
  });

  it('is false for a generic error', async () => {
    const { isRedisNotConfigured } = await import('@/lib/redis/redis');
    expect(isRedisNotConfigured(new Error('redis down'))).toBe(false);
    expect(isRedisNotConfigured('Redis is not configured')).toBe(false);
  });
});

describe('noteRedisSkipped', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.resetModules();
    logs = (await import('@/tests/support/log')).spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it('warns exactly once per process however many parts are skipped', async () => {
    const { noteRedisSkipped } = await import('@/lib/redis/redis-skip-notice');
    for (let i = 0; i < 25; i += 1) noteRedisSkipped();
    expect(logs.warn).toHaveBeenCalledTimes(1);
  });

  it('names every skipped part', async () => {
    const { noteRedisSkipped } = await import('@/lib/redis/redis-skip-notice');
    noteRedisSkipped();
    const text = JSON.stringify(logs.warn.mock.calls[0]);
    for (const part of ['rate limit', 'dedup', 'interaction log', 'counters']) {
      expect(text).toContain(part);
    }
  });
});
