import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const limit = vi.fn(async () => ({ success: false, reset: 0 }));

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = limit;
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

function ask(site: string | null, locale?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (site !== null) headers['Sec-Fetch-Site'] = site;
  if (locale) headers['x-site-locale'] = locale;
  return askRequest({ question: 'hi' }, { headers });
}

describe('ask cross-site gate', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    limit.mockClear();
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it.each(['cross-site', 'same-site'])(
    'refuses a %s browser request before it spends the visitor rate limit',
    async (site) => {
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(ask(site));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: askErrors.en.forbiddenOrigin });
      expect(limit).not.toHaveBeenCalled();
      const day = new Date().toISOString().slice(0, 10);
      expect(await redis.exists(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`)).toBe(0);
    },
  );

  it('answers the refusal in the page locale', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(ask('cross-site', 'pt'));
    expect(await res.json()).toEqual({ error: askErrors.pt.forbiddenOrigin });
  });

  it.each([['same-origin'], ['none'], [null]])(
    'lets Sec-Fetch-Site %s reach the rate limit',
    async (site) => {
      const { POST } = await import('@/app/api/ask/route');
      await POST(ask(site));
      expect(limit).toHaveBeenCalledTimes(1);
    },
  );
});
