import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

let logs: LogSpy;
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const STALE_TIMESTAMP = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();

function makeMockRequest(): NextRequest {
  return new Request('http://localhost/api/healthz') as unknown as NextRequest;
}

describe('GET /api/healthz liveness', () => {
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

  it('answers 200 ok with the build sha when Redis is reachable', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    const { GET } = await import('@/app/api/healthz/route');
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'ok', sha: 'abc1234' });
    expect(redis.callsOf('ping')).toHaveLength(1);
  });

  it('falls back to the local sha outside a Vercel build', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    const { GET } = await import('@/app/api/healthz/route');
    const body = (await (await GET(makeMockRequest())).json()) as { sha: string };
    expect(body.sha).toBe('local');
  });

  it('answers 503 degraded with the sha when Redis is unreachable', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    redis.failCommand('ping', new Error('connection refused'));
    const { GET } = await import('@/app/api/healthz/route');
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'degraded', sha: 'abc1234' });
  });

  it('does not report PSI staleness: a stale refresh key leaves it 200 and unread', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    await redis.set('meta:psi-last-run', STALE_TIMESTAMP);
    const { GET } = await import('@/app/api/healthz/route');
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
    expect(body).not.toHaveProperty('psiLastRun');
    expect(redis.callsOf('get')).toHaveLength(0);
  });
});
