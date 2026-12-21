import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

let logs: LogSpy;
const connectionMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: connectionMock,
}));

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

function makeMockRequest(ip = '203.0.113.7'): NextRequest {
  return new NextRequest('http://localhost/api/healthz', { headers: { 'x-forwarded-for': ip } });
}

describe('GET /api/healthz', () => {
  beforeEach(async () => {
    logs = spyOnLog();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
  });

  afterEach(() => {
    logs.restore();
    redis.recover();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('lets a prerender bail-out propagate instead of logging it as a rate-limit failure', async () => {
    const bailOut = new Error('needs to bail out of prerendering');
    connectionMock.mockRejectedValueOnce(bailOut);
    const { GET } = await import('@/app/api/healthz/route');
    await expect(GET(makeMockRequest())).rejects.toBe(bailOut);
    expect(redis.calls).toEqual([]);
  });

  it('returns 429 with Retry-After header when rate limit is exceeded', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const { GET } = await import('@/app/api/healthz/route');
    const busyClient = '203.0.113.8';
    const allowed = 120;
    for (let i = 0; i < allowed; i++)
      expect((await GET(makeMockRequest(busyClient))).status).toBe(200);
    redis.clearCalls();
    const res = await GET(makeMockRequest(busyClient));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(redis.callsOf('ping')).toHaveLength(0);
  });

  it('allows request and returns health status when rate limiter throws (fail-open)', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    redis.failCommand('evalsha', new Error('Redis down'));
    redis.failCommand('eval', new Error('Redis down'));

    const { GET } = await import('@/app/api/healthz/route');
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
    expect(logs.warn).toHaveBeenCalledWith('healthz rate-limit unavailable, allowing request', {
      err: expect.any(Error),
    });
  });
});
