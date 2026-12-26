import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as scores from '@/features/measured/server/lighthouse-scores';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const cachedScores = {
  performance: 97,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt: '2026-01-01T00:00:00.000Z',
};

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const request = (ip = '203.0.113.7') =>
  new NextRequest('http://localhost/api/lighthouse', {
    headers: { 'x-forwarded-for': ip },
  });

describe('GET /api/lighthouse', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    logs = (await import('@/tests/support/log')).spyOnLog();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    await redis.set(scores.lighthouseScoresKey('desktop'), cachedScores);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected network request')));
  });

  afterEach(() => {
    vi.useRealTimers();
    logs.restore();
    vi.unstubAllGlobals();
    redis.recover();
    vi.restoreAllMocks();
  });

  it('returns the scores in the envelope with a public cache-control header', async () => {
    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      requestId: res.headers.get('X-Request-Id'),
      data: cachedScores,
    });
    expect(body.requestId).toEqual(expect.any(String));

    const cc = res.headers.get('Cache-Control');
    expect(cc).toContain('public');
    expect(cc).toContain('max-age=90000');
  });

  it('returns fallback with no-store when getScores returns fallback', async () => {
    await redis.set(scores.lighthouseScoresKey('desktop'), scores.LIGHTHOUSE_FALLBACK);

    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    const body = await res.json();
    expect(body.data.fetchedAt).toBe('-');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns fallback with no-store when getScores throws', async () => {
    vi.spyOn(scores, 'getScores').mockRejectedValueOnce(new Error('PSI timeout'));

    const { GET } = await import('@/app/api/lighthouse/route');
    const req = request();
    const res = await GET(req);

    const body = await res.json();
    expect(body.data.fetchedAt).toBe('-');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 429 without reading scores once the client is over the limit', async () => {
    const { GET } = await import('@/app/api/lighthouse/route');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const allowed = 30;
    const busyClient = '203.0.113.8';
    for (let i = 0; i < allowed; i++) expect((await GET(request(busyClient))).status).toBe(200);
    redis.clearCalls();
    const res = await GET(request(busyClient));

    expect(res.status).toBe(429);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(redis.callsOf('get')).toHaveLength(0);
  });

  it('records the request event under the request id of the answer', async () => {
    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request('203.0.113.9'));
    const { requestId } = await res.json();

    expect(logs.info).toHaveBeenCalledWith(
      'api request',
      expect.objectContaining({
        route: '/api/lighthouse',
        status: 200,
        outcome: 'ok',
        requestId,
        rateLimited: false,
      }),
    );
  });

  it('records a refused request as rate limited, under the request id of the answer', async () => {
    const { GET } = await import('@/app/api/lighthouse/route');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const allowed = 30;
    const busyClient = '203.0.113.10';
    for (let i = 0; i < allowed; i++) await GET(request(busyClient));
    const res = await GET(request(busyClient));
    const { requestId } = await res.json();

    expect(logs.info).toHaveBeenLastCalledWith(
      'api request',
      expect.objectContaining({ status: 429, outcome: 'rate_limited', requestId }),
    );
  });

  it('logs why it serves the fallback, under the request id of the answer', async () => {
    const reason = new Error('PSI timeout');
    vi.spyOn(scores, 'getScores').mockRejectedValueOnce(reason);

    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request('203.0.113.11'));
    const { requestId } = await res.json();

    expect(logs.warn).toHaveBeenCalledWith('lighthouse scores unavailable, serving the fallback', {
      requestId,
      err: reason,
    });
  });

  it('still serves scores when the limiter is unavailable', async () => {
    redis.failCommand('evalsha', new Error('Upstash down'));
    redis.failCommand('eval', new Error('Upstash down'));

    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, data: cachedScores });
    expect(logs.warn).toHaveBeenCalledWith(
      'lighthouse rate-limit unavailable, allowing request',
      expect.objectContaining({ err: expect.any(Error) }),
    );
  });
});
