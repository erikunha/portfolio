import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const PRERENDER_INTERRUPT_DIGEST = 'NEXT_PRERENDER_INTERRUPTED';

function prerenderInterrupt(): Error {
  return Object.assign(new Error('Route needs to bail out of prerendering'), {
    digest: PRERENDER_INTERRUPT_DIGEST,
  });
}

const limitMock = vi.fn();
const getScoresMock = vi.fn();

vi.mock('@upstash/ratelimit', () => {
  function Ratelimit(this: object) {
    Object.assign(this, { limit: (...args: unknown[]) => limitMock(...args) });
  }
  Ratelimit.slidingWindow = () => ({});
  Ratelimit.fixedWindow = () => ({});
  return { Ratelimit };
});
vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

vi.mock('@/features/measured/server/lighthouse-scores', () => ({
  getScores: getScoresMock,
  LIGHTHOUSE_FALLBACK: { fetchedAt: '-' },
  LIGHTHOUSE_TTL_S: 86400,
}));

const interruptedRequest = {
  get headers(): Headers {
    throw prerenderInterrupt();
  },
} as unknown as NextRequest;

const request = new Request('http://localhost/api/lighthouse', {
  headers: { 'x-real-ip': '203.0.113.7' },
}) as unknown as NextRequest;

let logs: LogSpy;

beforeEach(() => {
  logs = spyOnLog();
  limitMock.mockReset();
  getScoresMock.mockReset();
});

afterEach(() => {
  logs.restore();
});

describe('route handlers during next build', () => {
  it('GET /api/lighthouse lets the prerender interrupt through and never reaches PSI', async () => {
    const { GET } = await import('@/app/api/lighthouse/route');
    await expect(GET(interruptedRequest)).rejects.toMatchObject({
      digest: PRERENDER_INTERRUPT_DIGEST,
    });
    expect(getScoresMock).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
  });

  it('GET /api/lighthouse mints no id and reads no clock before it reads the request', async () => {
    const randomUUID = vi.spyOn(crypto, 'randomUUID');
    const now = vi.spyOn(performance, 'now');
    const { GET } = await import('@/app/api/lighthouse/route');
    randomUUID.mockClear();
    now.mockClear();

    await expect(GET(interruptedRequest)).rejects.toMatchObject({
      digest: PRERENDER_INTERRUPT_DIGEST,
    });

    expect(randomUUID).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    randomUUID.mockRestore();
    now.mockRestore();
  });

  it('GET /api/lighthouse still allows the request when the rate limiter itself fails', async () => {
    limitMock.mockRejectedValue(new Error('redis down'));
    getScoresMock.mockResolvedValue({ fetchedAt: '2026-01-01T00:00:00.000Z' });
    const { GET } = await import('@/app/api/lighthouse/route');
    const res = await GET(request);
    expect(res.status).toBe(200);
    expect(getScoresMock).toHaveBeenCalledOnce();
  });

  it('withRateLimit lets the prerender interrupt through and never runs the handler', async () => {
    const handler = vi.fn(async () => new Response('ok'));
    const { withRateLimit } = await import('@/lib/server/rate-limit-guard');
    const guarded = withRateLimit(handler, () => ({ limit: limitMock }), 'too many requests');
    await expect(guarded(interruptedRequest)).rejects.toMatchObject({
      digest: PRERENDER_INTERRUPT_DIGEST,
    });
    expect(handler).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
  });

  it('withRateLimit still allows the request when the rate limiter itself fails', async () => {
    limitMock.mockRejectedValue(new Error('redis down'));
    const handler = vi.fn(async () => new Response('ok'));
    const { withRateLimit } = await import('@/lib/server/rate-limit-guard');
    const guarded = withRateLimit(handler, () => ({ limit: limitMock }), 'too many requests');
    const res = await guarded(request);
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });
});
