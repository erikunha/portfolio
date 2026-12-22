// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const LONGEST_ACCEPTED_WAIT_MS = 5_000;
const SHORTENED_WAIT_MS = 20;

function hangUntilAborted(_url: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });
}

describe('a Redis server that accepts the request and never answers', () => {
  const requestedWaits: number[] = [];
  const fetchMock = vi.fn(hangUntilAborted);

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockClear();
    requestedWaits.length = 0;
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      requestedWaits.push(ms);
      return realTimeout(SHORTENED_WAIT_MS);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['get', (r: import('@upstash/redis').Redis) => r.get('k')],
    ['pipeline', (r: import('@upstash/redis').Redis) => r.pipeline().incr('k').exec()],
    ['multi', (r: import('@upstash/redis').Redis) => r.multi().incr('k').exec()],
  ])('rejects a %s with a timeout and does not send it again', async (_name, run) => {
    const { getRedis } = await import('@/lib/redis/redis');
    await expect(run(getRedis())).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedWaits).toHaveLength(1);
    expect(requestedWaits[0]).toBeLessThanOrEqual(LONGEST_ACCEPTED_WAIT_MS);
  });

  it('gives each request its own limit, so one timeout does not poison the next call', async () => {
    const { getRedis } = await import('@/lib/redis/redis');
    const redis = getRedis();
    await expect(redis.get('k')).rejects.toMatchObject({ name: 'TimeoutError' });
    fetchMock.mockResolvedValueOnce(Response.json([{ result: 7 }]));
    await expect(redis.get('k')).resolves.toBe(7);
  });
});
