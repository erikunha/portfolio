import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { askRequest } from '@/features/ask/testing/ask-route';

const limit = vi.fn(async () => ({ success: false, reset: 0 }));
const persist = vi.fn(async () => undefined);

vi.mock('ai', () => ({ streamText: vi.fn() }));
vi.mock('@/lib/redis/redis', () => ({ hasRedisCredentials: vi.fn(() => false) }));
vi.mock('@/lib/server/client-ip', async () =>
  (await import('@/features/ask/testing/ask-route')).clientIpModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getAskLimit: vi.fn(() => ({ limit })),
  }),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule({
    reserveBudget: vi.fn(async () => ({ allowed: true, reserved: 0, pct: 0, budgetKey: 'k' })),
  }),
);
vi.mock('@/features/ask/server/dedup', async () =>
  (await import('@/features/ask/testing/ask-route')).dedupModule(),
);
vi.mock('@/features/ask/server/interaction-log', async () =>
  (await import('@/features/ask/testing/ask-route')).askLogModule(persist),
);
vi.mock('@/lib/server/ip-hash', async () =>
  (await import('@/features/ask/testing/ask-route')).ipHashModule(),
);
vi.mock('@/lib/log/log', async () =>
  (await import('@/features/ask/testing/ask-route')).logModule(),
);

function ask(site: string | null, locale?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (site !== null) headers['Sec-Fetch-Site'] = site;
  if (locale) headers['x-site-locale'] = locale;
  return askRequest({ question: 'hi' }, { headers });
}

describe('ask cross-site gate', () => {
  beforeEach(() => {
    vi.resetModules();
    limit.mockClear();
    persist.mockClear();
  });

  it.each(['cross-site', 'same-site'])(
    'refuses a %s browser request before it spends the visitor rate limit',
    async (site) => {
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(ask(site));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: askErrors.en.forbiddenOrigin });
      expect(limit).not.toHaveBeenCalled();
      expect(persist).not.toHaveBeenCalled();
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
