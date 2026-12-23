import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { social } from '@/content/social';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

let logs: LogSpy;

beforeEach(async () => {
  vi.resetModules();
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  logs = (await import('@/tests/support/log')).spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mockFetch.mockReset();
  delete process.env.PSI_API_KEY;
});

const CACHED_DESKTOP = {
  performance: 99,
  accessibility: 100,
  bestPractices: 95,
  seo: 100,
  fetchedAt: '2026-05-29T03:00:00.000Z',
};

function makePsiResponse(score = 0.99) {
  return {
    ok: true,
    json: async () => ({
      lighthouseResult: {
        categories: {
          performance: { score },
          accessibility: { score: 1 },
          'best-practices': { score: 0.95 },
          seo: { score: 1 },
        },
      },
    }),
  };
}

describe('getScores: cache hit', () => {
  it.each(['desktop', 'mobile'] as const)(
    'returns unavailable within 3s when the %s Redis read hangs',
    async (strategy) => {
      vi.useFakeTimers();
      process.env.PSI_API_KEY = 'test-key';
      redis.hangCommand('get');
      const { getScores, LIGHTHOUSE_FALLBACK } = await import(
        '@/features/measured/server/lighthouse-scores'
      );
      const settled = vi.fn();
      const result = getScores(strategy).then(settled);

      await vi.advanceTimersByTimeAsync(2_999);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledWith(LIGHTHOUSE_FALLBACK);
      await result;
      expect(mockFetch).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('returns cached value without fetching PSI', async () => {
    await redis.set('lh:scores:desktop', CACHED_DESKTOP);
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await getScores('desktop');
    expect(result).toEqual(CACHED_DESKTOP);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('defaults to desktop strategy', async () => {
    await redis.set('lh:scores:desktop', CACHED_DESKTOP);
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(getScores()).resolves.toEqual(CACHED_DESKTOP);
  });

  it('uses lh:scores:mobile key for mobile strategy', async () => {
    await redis.set('lh:scores:mobile', CACHED_DESKTOP);
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(getScores('mobile')).resolves.toEqual(CACHED_DESKTOP);
  });
});

describe('getScores: cache miss', () => {
  it('fetches from PSI and returns scores', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.99));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await getScores('desktop');
    expect(result.performance).toBe(99);
    expect(result.fetchedAt).not.toBe('-');
  });

  it('writes result to Redis with TTL', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.95));
    const { getScores, LIGHTHOUSE_TTL_S } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await getScores('desktop');
    await vi.waitFor(async () => {
      expect(await redis.get('lh:scores:desktop')).toMatchObject({ performance: 95 });
      expect(await redis.ttl('lh:scores:desktop')).toBe(LIGHTHOUSE_TTL_S);
    });
  });

  it('returns LIGHTHOUSE_FALLBACK when PSI_API_KEY is absent', async () => {
    delete process.env.PSI_API_KEY;
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    const result = await getScores('desktop');
    expect(result).toEqual(LIGHTHOUSE_FALLBACK);
    expect(result).toEqual({
      performance: 0,
      accessibility: 0,
      bestPractices: 0,
      seo: 0,
      fetchedAt: '-',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns LIGHTHOUSE_FALLBACK when PSI fetch throws', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockRejectedValue(new Error('network error'));
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    const result = await getScores('desktop');
    expect(result).toEqual(LIGHTHOUSE_FALLBACK);
    expect(logs.error).toHaveBeenCalledWith('PSI fetch failed', {
      err: expect.objectContaining({ message: 'network error' }),
      strategy: 'desktop',
    });
  });

  it('returns LIGHTHOUSE_FALLBACK when PSI returns non-OK status', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    });
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    const result = await getScores('desktop');
    expect(result).toEqual(LIGHTHOUSE_FALLBACK);
  });

  it('calls fetch with no cache option on cache miss', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.99));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await getScores('desktop');
    const init = mockFetch.mock.calls[0]?.[1];
    expect(mockFetch.mock.calls[0]?.[0]).toContain('pagespeedonline');
    expect(init).not.toHaveProperty('next');
    expect(init).not.toHaveProperty('cache');
  });

  it('sends the PSI key in a header, never in the request URL', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.99));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await getScores('desktop');
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain('test-key');
    expect(new URL(url).searchParams.has('key')).toBe(false);
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe('test-key');
  });

  it('logs error when Redis GET fails', async () => {
    redis.failCommand('get', new Error('Redis connection refused'));
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.99));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await getScores('desktop');
    expect(logs.error).toHaveBeenCalledWith(
      'Redis cache GET failed',
      expect.objectContaining({ strategy: 'desktop' }),
    );
  });
});

describe('refreshScores', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fetches from PSI even when cache is warm', async () => {
    await redis.set('lh:scores:desktop', CACHED_DESKTOP);
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.98));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await refreshScores('desktop');
    expect(result.performance).toBe(98);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('throws when PSI fetch fails', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockRejectedValue(new Error('PSI down'));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toThrow('PSI down');
  });

  it('throws when PSI_API_KEY is absent', async () => {
    delete process.env.PSI_API_KEY;
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toThrow('PSI_API_KEY is not set');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('throws when PSI returns non-OK status', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      text: async () => 'Service Unavailable',
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('desktop')).rejects.toThrow('PSI API returned 503');
    await vi.advanceTimersByTimeAsync(600);
    await assertion;
  });

  it('calls fetch with cache: no-store to bypass Next.js fetch cache', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.98));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('desktop');
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('pagespeedonline'),
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('awaits the Redis SET so the cron write completes before returning', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.95));
    vi.useFakeTimers();
    redis.delayCommand('set', 100);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const settled = vi.fn();
    const result = refreshScores('desktop').then(settled);
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(201);
    await result;
    expect(await redis.get('lh:scores:desktop')).toMatchObject({ performance: 95 });
  });

  it('throws when Redis SET fails during refresh', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.95));
    redis.failCommand('set', new Error('Redis write failed'));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toThrow('Redis write failed');
    expect(logs.error).toHaveBeenCalledWith('Redis cache set failed during refresh', {
      err: expect.objectContaining({ message: 'Redis write failed' }),
      strategy: 'desktop',
    });
  });
});

describe('refreshScores: error typing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('throws with status + preserved message on a non-ok PSI response', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    process.env.PSI_API_KEY = 'k';
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => '{"error":{"code":500,"message":"Lighthouse returned error"}}',
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('mobile')).rejects.toMatchObject({
      status: 500,
      message: expect.stringContaining('PSI API returned 500 for strategy=mobile'),
    });
    await vi.advanceTimersByTimeAsync(600);
    await assertion;
  });
});

describe('PSI fetch timeout: differentiated by path', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refreshScores (cron path) uses the long PSI timeout so real audits complete', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.98));
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const { refreshScores, PSI_REFRESH_TIMEOUT_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await refreshScores('desktop');
    expect(timeoutSpy).toHaveBeenCalledWith(PSI_REFRESH_TIMEOUT_MS);
    expect(PSI_REFRESH_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);
  });

  it('getScores cache-miss (request path) keeps the short timeout to protect LCP', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.99));
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const { getScores, PSI_REQUEST_TIMEOUT_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await getScores('desktop');
    expect(timeoutSpy).toHaveBeenCalledWith(PSI_REQUEST_TIMEOUT_MS);
    expect(PSI_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(8_000);
  });

  it('the cron timeout is strictly longer than the request timeout', async () => {
    const { PSI_REFRESH_TIMEOUT_MS, PSI_REQUEST_TIMEOUT_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    expect(PSI_REFRESH_TIMEOUT_MS).toBeGreaterThan(PSI_REQUEST_TIMEOUT_MS);
  });
});

describe('refreshScores: cron retry', () => {
  const okResp = () => makePsiResponse(0.99);
  const errResp = (status: number) => ({ ok: false, status, text: async () => 'err' });
  afterEach(() => {
    vi.useRealTimers();
  });
  const BACKOFF_ADVANCE_MS = 600;

  it('retries once on 500 then succeeds, writing the cache exactly once', async () => {
    vi.useFakeTimers();
    process.env.PSI_API_KEY = 'k';
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValueOnce(errResp(500)).mockResolvedValueOnce(okResp());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const p = refreshScores('mobile');
    await vi.advanceTimersByTimeAsync(BACKOFF_ADVANCE_MS);
    const res = await p;
    expect(res.performance).toBe(99);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const writtenKeys = redis.callsOf('set').map(({ args }) => args[0]);
    expect(writtenKeys.filter((key) => key === 'lh:scores:mobile')).toHaveLength(1);
    expect(writtenKeys.filter((key) => key === 'lh:scores:last-good:mobile')).toHaveLength(1);
  });

  it('retries on 429 then succeeds', async () => {
    vi.useFakeTimers();
    process.env.PSI_API_KEY = 'k';
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValueOnce(errResp(429)).mockResolvedValueOnce(okResp());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const p = refreshScores('desktop');
    await vi.advanceTimersByTimeAsync(BACKOFF_ADVANCE_MS);
    await expect(p).resolves.toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry on a timeout', async () => {
    process.env.PSI_API_KEY = 'k';
    mockFetch.mockRejectedValue(
      Object.assign(new Error('The operation was aborted due to timeout'), {
        name: 'TimeoutError',
      }),
    );
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('mobile')).rejects.toThrow(/aborted/);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('does NOT retry on a non-429 4xx', async () => {
    process.env.PSI_API_KEY = 'k';
    mockFetch.mockResolvedValue(errResp(403));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('mobile')).rejects.toMatchObject({ status: 403 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('exhausts retries on a persistent 500 (2 attempts, then throws)', async () => {
    vi.useFakeTimers();
    process.env.PSI_API_KEY = 'k';
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValue(errResp(500));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('mobile')).rejects.toMatchObject({ status: 500 });
    await vi.advanceTimersByTimeAsync(BACKOFF_ADVANCE_MS);
    await assertion;
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('skips the retry when the remaining budget is below the floor', async () => {
    process.env.PSI_API_KEY = 'k';
    const { refreshScores, PSI_STRATEGY_BUDGET_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    vi.useFakeTimers({ toFake: ['Date'], now: 0 });
    mockFetch.mockImplementation(async () => {
      vi.setSystemTime(PSI_STRATEGY_BUDGET_MS - 1_000);
      return errResp(500);
    });
    await expect(refreshScores('mobile')).rejects.toMatchObject({ status: 500 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('request path (getScores cache-miss) is single-shot: no retry on 500', async () => {
    process.env.PSI_API_KEY = 'k';
    mockFetch.mockResolvedValue(errResp(500));
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    const res = await getScores('mobile');
    expect(res).toEqual(LIGHTHOUSE_FALLBACK);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

const LAST_GOOD_DESKTOP = {
  performance: 97,
  accessibility: 100,
  bestPractices: 93,
  seo: 100,
  fetchedAt: '2026-05-27T03:00:00.000Z',
};

const LAST_GOOD_KEY_DESKTOP = 'lh:scores:last-good:desktop';
const LAST_GOOD_MAX_AGE_S = 7 * 24 * 3600;

describe('last-good copy: written on every successful fetch', () => {
  it('keeps a copy with a seven day expiry beside the cached scores when a request fills the cache, so week-old scores are never shown as stale', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.96));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await getScores('desktop');
    await vi.waitFor(async () => {
      expect(await redis.get(LAST_GOOD_KEY_DESKTOP)).toMatchObject({
        performance: 96,
        fetchedAt: expect.any(String),
      });
      expect(await redis.ttl(LAST_GOOD_KEY_DESKTOP)).toBe(LAST_GOOD_MAX_AGE_S);
    });
  });

  it('keeps a copy with a seven day expiry when the cron refreshes, awaited before it returns', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.94));
    vi.useFakeTimers();
    redis.delayCommand('set', 100);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const settled = vi.fn();
    const result = refreshScores('mobile').then(settled);
    await vi.advanceTimersByTimeAsync(199);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(101);
    await result;
    expect(await redis.get('lh:scores:last-good:mobile')).toMatchObject({ performance: 94 });
    expect(await redis.ttl('lh:scores:last-good:mobile')).toBe(LAST_GOOD_MAX_AGE_S);
  });

  it('does not fail the cron run when only the last-good copy cannot be written', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse(0.95));
    const set = redis.set.bind(redis);
    vi.spyOn(redis, 'set').mockImplementation((key, value, options) => {
      if (key !== LAST_GOOD_KEY_DESKTOP) return set(key, value, options);
      redis.failCommand('set', new Error('last-good write failed'));
      const result = set(key, value, options);
      redis.recover();
      return result;
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 95 });
    expect(await redis.get('lh:scores:desktop')).toMatchObject({ performance: 95 });
    expect(await redis.get(LAST_GOOD_KEY_DESKTOP)).toBeNull();
    expect(logs.error).toHaveBeenCalledWith(
      'Redis last-good set failed',
      expect.objectContaining({ strategy: 'desktop' }),
    );
  });
});

describe('last-good copy: served when today is unavailable', () => {
  it('returns the last good scores marked stale when the cache read times out', async () => {
    vi.useFakeTimers();
    process.env.PSI_API_KEY = 'test-key';
    await redis.set(LAST_GOOD_KEY_DESKTOP, LAST_GOOD_DESKTOP);
    redis.hangCommand('get');
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    const settled = vi.fn();
    const result = getScores('desktop').then(settled);
    await vi.advanceTimersByTimeAsync(0);
    redis.recover();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith({ ...LAST_GOOD_DESKTOP, stale: true });
    await result;
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('returns the last good scores marked stale when the cache is empty and PSI fails', async () => {
    await redis.set(LAST_GOOD_KEY_DESKTOP, LAST_GOOD_DESKTOP);
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockRejectedValue(new Error('network error'));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(getScores('desktop')).resolves.toEqual({ ...LAST_GOOD_DESKTOP, stale: true });
  });

  it('keeps the fallback when no last good copy exists', async () => {
    vi.useFakeTimers();
    redis.hangCommand('get');
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    const result = getScores('desktop');
    await vi.advanceTimersByTimeAsync(0);
    redis.recover();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(result).resolves.toEqual(LIGHTHOUSE_FALLBACK);
  });

  it('serves today scores unmarked when the cache is healthy', async () => {
    await redis.set('lh:scores:desktop', CACHED_DESKTOP);
    await redis.set(LAST_GOOD_KEY_DESKTOP, LAST_GOOD_DESKTOP);
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await getScores('desktop');
    expect(result).toEqual(CACHED_DESKTOP);
    expect(result).not.toHaveProperty('stale');
  });
});

describe('PSI request and refusal', () => {
  it('asks for the four categories of the site under the chosen strategy, with the site as referrer', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('mobile');
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    const query = new URL(url).searchParams;
    expect(query.get('url')).toBe(social.site);
    expect(query.get('strategy')).toBe('mobile');
    expect(query.getAll('category')).toEqual([
      'PERFORMANCE',
      'ACCESSIBILITY',
      'BEST_PRACTICES',
      'SEO',
    ]);
    expect(new Headers(init.headers).get('referer')).toBe(`${social.site}/`);
  });

  it.each([
    ['cut at 500 characters', async () => `${'x'.repeat(500)}tail`, 'x'.repeat(500)],
    [
      'marked unreadable when it cannot be read',
      async () => {
        throw new Error('stream broke');
      },
      '(unreadable)',
    ],
  ])('names the refusal and quotes its body, %s', async (_name, text, quoted) => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue({ ok: false, status: 400, text });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toMatchObject({
      name: 'PsiHttpError',
      status: 400,
      message: `PSI API returned 400 for strategy=desktop: ${quoted}`,
    });
  });
});

describe('refreshScores: retry limits', () => {
  const BACKOFF_MAX_MS = 1_000;
  const RETRY_FLOOR_MS = 8_000;
  const refusal = (status: number) => ({ ok: false, status, text: async () => 'err' });

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    process.env.PSI_API_KEY = 'test-key';
  });

  it.each([
    [599, 2],
    [600, 1],
  ])('makes the right number of attempts on status %i: %i', async (status, attempts) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValue(refusal(status));
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('desktop')).rejects.toMatchObject({ status });
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    await assertion;
    expect(mockFetch).toHaveBeenCalledTimes(attempts);
  });

  it('waits 500 ms plus a random share of 500 ms before the retry', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    mockFetch.mockResolvedValueOnce(refusal(500)).mockResolvedValueOnce(makePsiResponse());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 99 });
    await vi.advanceTimersByTimeAsync(749);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await assertion;
  });

  const incomplete = () => ({
    ok: true,
    json: async () => ({
      lighthouseResult: { categories: { performance: { score: null } } },
    }),
  });

  it('retries an answer with missing category scores and keeps the complete one', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(makePsiResponse());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 99 });
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    await assertion;
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(await redis.get('lh:scores:desktop')).toMatchObject({ performance: 99 });
  });

  it('gives up on missing category scores after the second attempt', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mockFetch.mockResolvedValue(incomplete());
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const assertion = expect(refreshScores('desktop')).rejects.toThrow(
      /missing category scores: performance, accessibility, best-practices, seo$/,
    );
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    await assertion;
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(await redis.get('lh:scores:desktop')).toBeNull();
  });

  it('gives the retry only what is left of the strategy budget', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { refreshScores, PSI_STRATEGY_BUDGET_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    mockFetch
      .mockImplementationOnce(async () => {
        vi.setSystemTime(20_000);
        return refusal(500);
      })
      .mockResolvedValueOnce(makePsiResponse());
    const assertion = expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 99 });
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    await assertion;
    expect(timeout).toHaveBeenLastCalledWith(PSI_STRATEGY_BUDGET_MS - 20_500);
  });

  it('still retries when exactly the retry floor is left', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { refreshScores, PSI_STRATEGY_BUDGET_MS } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    mockFetch
      .mockImplementationOnce(async () => {
        vi.setSystemTime(PSI_STRATEGY_BUDGET_MS - RETRY_FLOOR_MS);
        return refusal(500);
      })
      .mockResolvedValueOnce(makePsiResponse());
    const assertion = expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 99 });
    await vi.advanceTimersByTimeAsync(BACKOFF_MAX_MS);
    await assertion;
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe('Redis failures are logged', () => {
  it('still answers a request and logs when the deferred cache write fails', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue(makePsiResponse());
    redis.failCommand('set', new Error('Redis write failed'));
    const { getScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(getScores('desktop')).resolves.toMatchObject({ performance: 99 });
    await vi.waitFor(() => {
      expect(logs.error).toHaveBeenCalledWith('Redis cache set failed', {
        err: expect.objectContaining({ message: 'Redis write failed' }),
      });
    });
  });

  it('serves the fallback and logs when the last-good copy cannot be read', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockRejectedValue(new Error('network error'));
    redis.failCommand('get', new Error('Redis read failed'));
    const { getScores, LIGHTHOUSE_FALLBACK } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await expect(getScores('mobile')).resolves.toEqual(LIGHTHOUSE_FALLBACK);
    expect(logs.error).toHaveBeenCalledWith('Redis last-good GET failed', {
      err: expect.objectContaining({ message: 'Redis read failed' }),
      strategy: 'mobile',
    });
  });
});

const SCORE_KEY = 'lh:scores:desktop';
const LAST_GOOD_KEY = 'lh:scores:last-good:desktop';
const METRICS_KEY = 'lh:metrics:desktop';

const SEEDED_SCORES = {
  performance: 71,
  accessibility: 72,
  bestPractices: 73,
  seo: 74,
  fetchedAt: '2026-05-29T03:00:00.000Z',
};
const SEEDED_METRICS = { fcp: 1, fetchedAt: '2026-05-29T03:00:00.000Z' };

const complete = () => ({
  performance: { score: 0.9 },
  accessibility: { score: 1 },
  'best-practices': { score: 0.95 },
  seo: { score: 1 },
});

const without = (...names: string[]) => ({
  lighthouseResult: {
    categories: Object.fromEntries(
      Object.entries(complete()).filter(([name]) => !names.includes(name)),
    ),
  },
});

const withScore = (name: string, category: { score?: number | null }) => ({
  lighthouseResult: { categories: { ...complete(), [name]: category } },
});

const ALL = 'performance, accessibility, best-practices, seo';

const INCOMPLETE_ANSWERS: [string, unknown, string][] = [
  ['there is no lighthouseResult', {}, ALL],
  ['there are no categories', { lighthouseResult: {} }, ALL],
  ['performance is absent', without('performance'), 'performance'],
  ['accessibility is absent', without('accessibility'), 'accessibility'],
  ['best-practices is absent', without('best-practices'), 'best-practices'],
  ['seo is absent', without('seo'), 'seo'],
  ['a score is null', withScore('performance', { score: null }), 'performance'],
  ['a category has no score', withScore('seo', {}), 'seo'],
  ['two categories are absent', without('accessibility', 'seo'), 'accessibility, seo'],
];

function answer(payload: unknown) {
  process.env.PSI_API_KEY = 'test-key';
  mockFetch.mockResolvedValue({ ok: true, json: async () => payload });
}

const load = () => import('@/features/measured/server/lighthouse-scores');

describe.each(INCOMPLETE_ANSWERS)('a PageSpeed answer where %s', (_name, payload, missing) => {
  it('makes refreshScores reject, name what is missing and leave every key as it was', async () => {
    await redis.set(SCORE_KEY, SEEDED_SCORES);
    await redis.set(LAST_GOOD_KEY, SEEDED_SCORES);
    await redis.set(METRICS_KEY, SEEDED_METRICS);
    answer(payload);

    const { refreshScores } = await load();

    await expect(refreshScores('desktop')).rejects.toThrow(
      new RegExp(`missing category scores: ${missing}$`),
    );

    expect(await redis.get(SCORE_KEY)).toEqual(SEEDED_SCORES);
    expect(await redis.get(LAST_GOOD_KEY)).toEqual(SEEDED_SCORES);
    expect(await redis.get(METRICS_KEY)).toEqual(SEEDED_METRICS);
  });

  it('makes getScores serve the last good scores as stale and store nothing', async () => {
    await redis.set(LAST_GOOD_KEY, SEEDED_SCORES);
    answer(payload);

    const { getScores } = await load();

    expect(await getScores('desktop')).toEqual({ ...SEEDED_SCORES, stale: true });

    expect(await redis.get(SCORE_KEY)).toBeNull();
    expect(await redis.get(LAST_GOOD_KEY)).toEqual(SEEDED_SCORES);
    expect(await redis.get(METRICS_KEY)).toBeNull();
  });

  it('makes getScores answer unavailable when there is no last good copy', async () => {
    answer(payload);

    const { getScores, LIGHTHOUSE_FALLBACK } = await load();

    expect(await getScores('desktop')).toEqual(LIGHTHOUSE_FALLBACK);

    expect(await redis.get(SCORE_KEY)).toBeNull();
    expect(await redis.get(LAST_GOOD_KEY)).toBeNull();
    expect(await redis.get(METRICS_KEY)).toBeNull();
  });
});

describe('a PageSpeed score of zero', () => {
  it('is reported and stored as 0', async () => {
    const zero = { score: 0 };
    answer({
      lighthouseResult: {
        categories: { performance: zero, accessibility: zero, 'best-practices': zero, seo: zero },
      },
    });
    const zeros = { performance: 0, accessibility: 0, bestPractices: 0, seo: 0 };

    const { refreshScores } = await load();

    expect(await refreshScores('desktop')).toMatchObject(zeros);
    expect(await redis.get(SCORE_KEY)).toMatchObject(zeros);
  });
});
