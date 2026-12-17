import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const redisMockGet = vi.fn();
const redisMockSet = vi.fn();
const limitMock = vi.fn();
const connectionMock = vi.fn(() => Promise.resolve());

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: connectionMock,
}));
vi.mock('@/lib/redis/redis', () => ({
  getRedis: vi.fn(() => ({ get: redisMockGet, set: redisMockSet })),
}));
vi.mock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '1.2.3.4') }));
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule({
    getHealthzLimit: vi.fn(() => ({ limit: limitMock })),
  }),
);

const HOUR_MS = 60 * 60 * 1000;
const FRESH_TIMESTAMP = new Date(Date.now() - HOUR_MS).toISOString();
const STALE_TIMESTAMP = new Date(Date.now() - 26 * HOUR_MS).toISOString();

const LAST_RUN_KEY = 'meta:psi-last-run';
const DESKTOP_KEY = 'lh:scores:desktop';
const MOBILE_KEY = 'lh:scores:mobile';

interface StatusBody {
  sha: string;
  stale: boolean;
  psiLastRun: string | null;
  psiAgeMs: number | null;
  psiScores: { desktop: boolean; mobile: boolean };
}

const scoreRecord = (fetchedAt: string, overrides: Record<string, unknown> = {}) => ({
  performance: 99,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt,
  ...overrides,
});

interface Stored {
  lastRun?: string | null;
  desktop?: unknown;
  mobile?: unknown;
}

function storeInRedis({ lastRun = null, desktop = null, mobile = null }: Stored): void {
  const byKey: Record<string, unknown> = {
    [LAST_RUN_KEY]: lastRun,
    [DESKTOP_KEY]: desktop,
    [MOBILE_KEY]: mobile,
  };
  redisMockGet.mockImplementation(async (key: string) => byKey[key] ?? null);
}

const FRESH_STORE: Stored = {
  lastRun: FRESH_TIMESTAMP,
  desktop: scoreRecord(FRESH_TIMESTAMP),
  mobile: scoreRecord(FRESH_TIMESTAMP),
};

function makeMockRequest(): NextRequest {
  return new Request('http://localhost/api/status') as unknown as NextRequest;
}

async function readStatus(): Promise<{ res: Response; body: StatusBody }> {
  const { GET } = await import('@/app/api/status/route');
  const res = await GET(makeMockRequest());
  return { res, body: (await res.clone().json()) as StatusBody };
}

describe('GET /api/status freshness', () => {
  beforeEach(() => {
    vi.resetModules();
    redisMockGet.mockReset();
    limitMock.mockReset();
    limitMock.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lets a prerender bail-out propagate instead of logging it as a rate-limit failure', async () => {
    const bailOut = new Error('needs to bail out of prerendering');
    connectionMock.mockRejectedValueOnce(bailOut);
    const { GET } = await import('@/app/api/status/route');
    await expect(GET(makeMockRequest())).rejects.toBe(bailOut);
    expect(limitMock).not.toHaveBeenCalled();
  });

  it('reports a fresh PSI run as not stale with its age and the sha', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    storeInRedis(FRESH_STORE);
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body.sha).toBe('abc1234');
    expect(body.stale).toBe(false);
    expect(body.psiLastRun).toBe(FRESH_TIMESTAMP);
    expect(body.psiAgeMs).toBeGreaterThanOrEqual(HOUR_MS);
    expect(body.psiAgeMs).toBeLessThan(2 * HOUR_MS);
    expect(body.psiScores).toEqual({ desktop: true, mobile: true });
  });

  it('flags a PSI run older than 25h as stale and still answers 200', async () => {
    storeInRedis({ ...FRESH_STORE, lastRun: STALE_TIMESTAMP });
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(body.stale).toBe(true);
    expect(body.psiLastRun).toBe(STALE_TIMESTAMP);
    expect(body.psiAgeMs).toBeGreaterThan(25 * HOUR_MS);
  });

  it('flags an invalid PSI timestamp as stale with no age', async () => {
    storeInRedis({ ...FRESH_STORE, lastRun: 'not-a-date' });
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(body.stale).toBe(true);
    expect(body.psiLastRun).toBe('not-a-date');
    expect(body.psiAgeMs).toBeNull();
  });

  it('flags a missing PSI key as stale and reports the local sha', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    redisMockGet.mockResolvedValue(null);
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(body.sha).toBe('local');
    expect(body.stale).toBe(true);
    expect(body.psiLastRun).toBeNull();
    expect(body.psiAgeMs).toBeNull();
  });

  it('flags the data stale and answers 200, never 503, when Redis throws', async () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc1234');
    redisMockGet.mockRejectedValue(new Error('connection refused'));
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(body.sha).toBe('abc1234');
    expect(body.stale).toBe(true);
    expect(body.psiLastRun).toBeNull();
  });

  it('answers 429 with Retry-After and skips Redis when the rate limit is exceeded', async () => {
    limitMock.mockResolvedValue({ success: false });
    const { GET } = await import('@/app/api/status/route');
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(redisMockGet).not.toHaveBeenCalled();
  });

  it('allows the request when the rate limiter throws (fail-open)', async () => {
    limitMock.mockRejectedValue(new Error('Redis down'));
    storeInRedis(FRESH_STORE);
    const { res, body } = await readStatus();

    expect(res.status).toBe(200);
    expect(body.stale).toBe(false);
  });

  it('reads each PSI key once for two requests inside the cache window', async () => {
    storeInRedis(FRESH_STORE);
    const { GET } = await import('@/app/api/status/route');
    await GET(makeMockRequest());
    const res = await GET(makeMockRequest());

    expect(res.status).toBe(200);
    expect(redisMockGet.mock.calls.map(([key]) => key).sort()).toEqual(
      [DESKTOP_KEY, LAST_RUN_KEY, MOBILE_KEY].sort(),
    );
  });
});

describe('GET /api/status strategy scores', () => {
  beforeEach(() => {
    vi.resetModules();
    redisMockGet.mockReset();
    redisMockSet.mockReset();
    limitMock.mockReset();
    limitMock.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['mobile', { ...FRESH_STORE, mobile: null }, { desktop: true, mobile: false }],
    ['desktop', { ...FRESH_STORE, desktop: null }, { desktop: false, mobile: true }],
  ])(
    'flags the data stale when a fresh refresh timestamp has no %s score',
    async (_strategy, stored, expected) => {
      storeInRedis(stored);
      const { res, body } = await readStatus();

      expect(res.status).toBe(200);
      expect(body.stale).toBe(true);
      expect(body.psiScores).toEqual(expected);
      expect(body.psiAgeMs).toBeLessThan(2 * HOUR_MS);
    },
  );

  it('flags the data stale when both scores are missing under a fresh refresh timestamp', async () => {
    storeInRedis({ lastRun: FRESH_TIMESTAMP });
    const { body } = await readStatus();

    expect(body.stale).toBe(true);
    expect(body.psiScores).toEqual({ desktop: false, mobile: false });
  });

  it('flags a score fetched longer ago than the freshness window as unusable', async () => {
    storeInRedis({ ...FRESH_STORE, mobile: scoreRecord(STALE_TIMESTAMP) });
    const { body } = await readStatus();

    expect(body.stale).toBe(true);
    expect(body.psiScores).toEqual({ desktop: true, mobile: false });
  });

  it('attributes an expired desktop score to desktop, not to mobile', async () => {
    storeInRedis({ ...FRESH_STORE, desktop: scoreRecord(STALE_TIMESTAMP) });
    const { body } = await readStatus();

    expect(body.stale).toBe(true);
    expect(body.psiScores).toEqual({ desktop: false, mobile: true });
  });

  it('reads each score record under the key of its own strategy', async () => {
    storeInRedis({
      lastRun: FRESH_TIMESTAMP,
      desktop: scoreRecord(FRESH_TIMESTAMP),
      mobile: scoreRecord(STALE_TIMESTAMP),
    });
    const { body } = await readStatus();

    expect(redisMockGet).toHaveBeenCalledWith(DESKTOP_KEY);
    expect(redisMockGet).toHaveBeenCalledWith(MOBILE_KEY);
    expect(body.psiScores).toEqual({ desktop: true, mobile: false });
  });

  it.each([
    [
      'a performance score that is not a number',
      scoreRecord(FRESH_TIMESTAMP, { performance: '99' }),
    ],
    ['a missing category', scoreRecord(FRESH_TIMESTAMP, { seo: undefined })],
    ['the unavailable fallback record', scoreRecord('-', { performance: 0 })],
    ['a fetch time that is not a date', scoreRecord('not-a-date')],
    ['a string instead of a record', 'ok'],
  ])('flags a stored score with %s as unusable', async (_label, mobile) => {
    storeInRedis({ ...FRESH_STORE, mobile });
    const { body } = await readStatus();

    expect(body.stale).toBe(true);
    expect(body.psiScores).toEqual({ desktop: true, mobile: false });
  });

  it('is fresh only for the records the refresh writer stores, under the keys it uses', async () => {
    const PSI_RESPONSE = {
      ok: true,
      json: async () => ({
        lighthouseResult: {
          categories: {
            performance: { score: 0.99 },
            accessibility: { score: 1 },
            'best-practices': { score: 0.95 },
            seo: { score: 1 },
          },
        },
      }),
    };
    vi.stubEnv('PSI_API_KEY', 'test-key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(PSI_RESPONSE));
    const store = new Map<string, unknown>([[LAST_RUN_KEY, FRESH_TIMESTAMP]]);
    redisMockSet.mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value);
      return 'OK';
    });
    redisMockGet.mockImplementation(async (key: string) => store.get(key) ?? null);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');

    await refreshScores('desktop');
    const afterDesktop = await readStatus();
    expect(afterDesktop.body.psiScores).toEqual({ desktop: true, mobile: false });
    expect(afterDesktop.body.stale).toBe(true);

    await refreshScores('mobile');
    vi.resetModules();
    const afterBoth = await readStatus();
    expect(afterBoth.body.psiScores).toEqual({ desktop: true, mobile: true });
    expect(afterBoth.body.stale).toBe(false);
  });
});
