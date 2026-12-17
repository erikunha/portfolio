import { afterEach, describe, expect, it, vi } from 'vitest';

const TEST_CRON_SECRET = 'x'.repeat(24);
const METRICS_KEY_DESKTOP = 'lh:metrics:desktop';
const METRICS_KEY_MOBILE = 'lh:metrics:mobile';
const LCP_SELECTOR = 'div.hero > h1';

const mockGet = vi.fn();
const mockSet = vi.fn();
vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({ get: mockGet, set: mockSet, del: vi.fn(), pipeline: vi.fn() }),
}));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

afterEach(() => {
  vi.resetModules();
  mockGet.mockReset();
  mockSet.mockReset();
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
  mockSet.mockResolvedValue('OK');
  mockFetch.mockResolvedValue(psiResponse(audits));
}

function metricsWrite(key: string) {
  return mockSet.mock.calls.find((c) => c[0] === key);
}

describe('PSI metric breakdown: storage', () => {
  it('writes the five metrics and the LCP selector to lh:metrics:<strategy> on refresh', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores, LIGHTHOUSE_TTL_S } = await import(
      '@/features/measured/server/lighthouse-scores'
    );
    await refreshScores('desktop');
    const call = metricsWrite(METRICS_KEY_DESKTOP);
    expect(call?.[1]).toEqual({
      fcp: 900,
      lcp: 1800,
      tbt: 120,
      cls: 0.02,
      speedIndex: 1500,
      lcpElement: LCP_SELECTOR,
      fetchedAt: expect.any(String),
    });
    expect(call?.[2]).toEqual({ ex: LIGHTHOUSE_TTL_S });
  });

  it('keys the breakdown per strategy', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('mobile');
    expect(metricsWrite(METRICS_KEY_MOBILE)).toBeDefined();
    expect(metricsWrite(METRICS_KEY_DESKTOP)).toBeUndefined();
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
    expect(metricsWrite(METRICS_KEY_DESKTOP)?.[1]).toEqual({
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
    mockSet.mockImplementation(async (key: string) => {
      if (key === METRICS_KEY_DESKTOP) throw new Error('metrics write failed');
      return 'OK';
    });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).resolves.toMatchObject({ performance: 90 });
  });

  it('writes no metrics key when the PSI read fails', async () => {
    process.env.PSI_API_KEY = 'test-key';
    mockFetch.mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' });
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await expect(refreshScores('desktop')).rejects.toThrow();
    expect(metricsWrite(METRICS_KEY_DESKTOP)).toBeUndefined();
  });

  it('keeps the score keys and score values unchanged', async () => {
    setupFetch(FULL_AUDITS);
    const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
    await refreshScores('desktop');
    const keys = mockSet.mock.calls.map((c) => c[0]);
    expect(keys).toContain('lh:scores:desktop');
    expect(keys).toContain('lh:scores:last-good:desktop');
    expect(mockSet.mock.calls.find((c) => c[0] === 'lh:scores:desktop')?.[1]).toEqual({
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
    expect(body.metrics.desktop).toMatchObject({ fcp: 900, lcp: 1800, lcpElement: LCP_SELECTOR });
    expect(body.metrics.mobile).toMatchObject({ tbt: 120, cls: 0.02, speedIndex: 1500 });
    expect(body.desktop).not.toHaveProperty('metrics');
    expect(body.desktop.performance).toBe(90);
  });

  it('reports null metrics for a strategy that failed', async () => {
    process.env.PSI_API_KEY = 'test-key';
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    mockSet.mockResolvedValue('OK');
    mockFetch.mockRejectedValue(new Error('down'));
    const { GET } = await import('@/app/api/psi-refresh/route');
    const req = new Request('http://localhost/api/psi-refresh', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    });
    const body = await (await GET(req as never)).json();
    expect(body.metrics).toEqual({ desktop: null, mobile: null });
  });
});
