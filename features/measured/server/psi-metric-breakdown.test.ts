import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const TEST_CRON_SECRET = 'x'.repeat(24);
const METRICS_KEY_DESKTOP = 'lh:metrics:desktop';
const METRICS_KEY_MOBILE = 'lh:metrics:mobile';
const LCP_SELECTOR = 'div.hero > h1';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  mockFetch.mockReset();
  delete process.env.PSI_API_KEY;
  delete process.env.CRON_SECRET;
});

type AuditMap = Record<string, unknown>;

function psiResponse(audits: AuditMap) {
  return {
    ok: true,
    json: async () => ({
      lighthouseResult: {
        categories: {
          performance: { score: 0.9 },
          accessibility: { score: 1 },
          'best-practices': { score: 0.95 },
          seo: { score: 1 },
        },
        audits,
      },
    }),
  };
}

const FULL_AUDITS: AuditMap = {
  'first-contentful-paint': { numericValue: 900 },
  'largest-contentful-paint': { numericValue: 1800 },
  'total-blocking-time': { numericValue: 120 },
  'cumulative-layout-shift': { numericValue: 0.02 },
  'speed-index': { numericValue: 1500 },
  'lcp-breakdown-insight': {
    details: {
      type: 'list',
      items: [
        { type: 'table', items: [] },
        { type: 'node', selector: LCP_SELECTOR },
      ],
    },
  },
};

function setupFetch(audits: AuditMap) {
  process.env.PSI_API_KEY = 'test-key';
  mockFetch.mockResolvedValue(psiResponse(audits));
}

describe('PSI metric breakdown: storage', () => {
  it('writes the five metrics and the LCP selector to lh:metrics:<strategy> on refresh', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores, LIGHTHOUSE_TTL_S } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await refreshScores('desktop');
    expect(await redis.get(METRICS_KEY_DESKTOP)).toEqual({
      fcp: 900,
      lcp: 1800,
      tbt: 120,
      cls: 0.02,
      speedIndex: 1500,
      lcpElement: LCP_SELECTOR,
      fetchedAt: expect.any(String),
    });
    expect(await redis.ttl(METRICS_KEY_DESKTOP)).toBe(LIGHTHOUSE_TTL_S);
  });

  it('keys the breakdown per strategy', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('mobile');
    expect(await redis.get(METRICS_KEY_MOBILE)).not.toBeNull();
    expect(await redis.get(METRICS_KEY_DESKTOP)).toBeNull();
  });

  it('leaves a missing or malformed metric null and still refreshes', async () => {
    setupFetch({
      'first-contentful-paint': { numericValue: 'fast' },
      'largest-contentful-paint': {},
      'cumulative-layout-shift': { numericValue: 0.1 },
      'lcp-breakdown-insight': { details: { type: 'list', items: [] } },
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await refreshScores('desktop');
    expect(result.performance).toBe(90);
    expect(await redis.get(METRICS_KEY_DESKTOP)).toEqual({
      fcp: null,
      lcp: null,
      tbt: null,
      cls: 0.1,
      speedIndex: null,
      lcpElement: null,
      fetchedAt: expect.any(String),
    });
  });

  it('does not fail the refresh when the metrics write rejects', async () => {
    setupFetch(FULL_AUDITS);
    const set = redis.set.bind(redis);
    vi.spyOn(redis, 'set').mockImplementation(async (key, ...rest) => {
      if (key === METRICS_KEY_DESKTOP) throw new Error('metrics write failed');
      return set(key, ...rest);
    });
    const logs = (await import('@/tests/support/log')).spyOnLog();
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 90 });
    expect(logs.error).toHaveBeenCalledWith('Redis metrics set failed', {
      err: expect.objectContaining({ message: 'metrics write failed' }),
      strategy: 'desktop',
    });
  });

  it.each([
    ['there is no breakdown audit', {}],
    ['the breakdown audit has no details', { 'lcp-breakdown-insight': {} }],
    ['the details have no item list', { 'lcp-breakdown-insight': { details: { type: 'list' } } }],
    [
      'the node selector is empty',
      { 'lcp-breakdown-insight': { details: { items: [{ type: 'node', selector: '' }] } } },
    ],
  ])('stores no LCP element when %s', async (_name, audits) => {
    setupFetch(audits);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await refreshScores('desktop');
    expect(result.metrics?.lcpElement).toBeNull();
  });

  it.each([
    ['the audit list is null', null],
    ['the audit is null', { 'first-contentful-paint': null }],
    [
      'the number is not finite',
      { 'first-contentful-paint': { numericValue: Number.POSITIVE_INFINITY } },
    ],
  ])('reports a null metric when %s', async (_name, audits) => {
    setupFetch(audits as unknown as AuditMap);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await refreshScores('desktop');
    expect(result.metrics?.fcp).toBeNull();
  });

  it('reports every metric null when the answer carries no audits', async () => {
    setupFetch(undefined as unknown as AuditMap);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    const result = await refreshScores('desktop');
    expect(result.metrics).toEqual({
      fcp: null,
      lcp: null,
      tbt: null,
      cls: null,
      speedIndex: null,
      lcpElement: null,
      fetchedAt: expect.any(String),
    });
  });

  it('writes no metrics key when the PSI read fails', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toThrow();
    expect(await redis.get(METRICS_KEY_DESKTOP)).toBeNull();
  });

  it('keeps the score keys and score values unchanged', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('desktop');
    expect(await redis.exists('lh:scores:last-good:desktop')).toBe(1);
    expect(await redis.get('lh:scores:desktop')).toEqual({
      performance: 90,
      accessibility: 100,
      bestPractices: 95,
      seo: 100,
      fetchedAt: expect.any(String),
    });
  });
});

describe('PSI metric breakdown: route response', () => {
  it('returns the breakdown per strategy beside the unchanged scores', async () => {
    setupFetch(FULL_AUDITS);
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const { GET } = await import('@/app/api/psi-refresh/route');
    const req = new Request('http://localhost/api/psi-refresh', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    });
    const res = await GET(req as never);
    const body = await res.json();
    expect(body.data.metrics.desktop).toMatchObject({
      fcp: 900,
      lcp: 1800,
      lcpElement: LCP_SELECTOR,
    });
    expect(body.data.metrics.mobile).toMatchObject({ tbt: 120, cls: 0.02, speedIndex: 1500 });
    expect(body.data.desktop).not.toHaveProperty('metrics');
    expect(body.data.desktop.performance).toBe(90);
  });

  it('names every strategy that failed and returns no metrics for it', async () => {
    process.env.PSI_API_KEY = 'test-key';
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    mockFetch.mockRejectedValue(new Error('down'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    const req = new Request('http://localhost/api/psi-refresh', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    });
    const body = await (await GET(req as never)).json();
    expect(body).not.toHaveProperty('data');
    expect(body.error.issues).toEqual([
      { path: ['desktop'], code: 'refresh_failed' },
      { path: ['mobile'], code: 'refresh_failed' },
    ]);
  });
});
