import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const TEST_CRON_SECRET = 'x'.repeat(24);
const DAILY = 'days';
const RETRY_SOON = 'minutes';
const FALLBACK_FETCHED_AT = '-';
const COLD_IMPORT_TIMEOUT_MS = 30_000;
const HTTP_SERVER_ERROR = 500;

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  revalidateTag: vi.fn(),
  getAskMetrics: vi.fn(),
  getScores: vi.fn(),
  refreshScores: vi.fn(),
}));

vi.mock('next/cache', () => ({
  cacheLife: mocks.cacheLife,
  cacheTag: mocks.cacheTag,
  revalidateTag: mocks.revalidateTag,
}));
vi.mock('@/features/ask/server/metrics', () => ({ getAskMetrics: mocks.getAskMetrics }));
vi.mock('@/features/measured/server/lighthouse-scores', () => ({
  getScores: mocks.getScores,
  refreshScores: mocks.refreshScores,
  LIGHTHOUSE_TTL_S: 90_000,
  LIGHTHOUSE_FALLBACK: {
    performance: 0,
    accessibility: 0,
    bestPractices: 0,
    seo: 0,
    fetchedAt: FALLBACK_FETCHED_AT,
  },
}));
vi.mock('@/lib/redis/redis', () => fakeRedisModule());

const METRICS = {
  evalPassRate: 0.95,
  jailbreakResistance: 1,
  p95LatencyMs: 2840,
  costPerAnswer: 0.0021,
  lastRun: '2026-12-10T05:00:00.000Z',
};
const FRESH_SCORES = {
  performance: 100,
  accessibility: 100,
  bestPractices: 100,
  seo: 100,
  fetchedAt: '2026-12-10T03:00:00.000Z',
};

const loadAskSection = () => import('@/app/_composition/AiMetricsSection/AiMetricsSection');
const loadPerfSection = () => import('@/features/measured/ui/LivePerfSection/LivePerfSection');
const loadCronRoute = () => import('@/app/api/psi-refresh/route');

beforeAll(async () => {
  vi.stubEnv('CRON_SECRET', TEST_CRON_SECRET);
  await loadAskSection();
  await loadPerfSection();
  await loadCronRoute();
  vi.unstubAllEnvs();
}, COLD_IMPORT_TIMEOUT_MS);

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  delete process.env.CRON_SECRET;
});

const lifetimes = () => mocks.cacheLife.mock.calls.map(([profile]) => profile);
const tags = () => mocks.cacheTag.mock.calls.flat();

async function readAsk(locale: SiteLocale = SITE_LOCALE.en) {
  const { AiMetricsData } = await loadAskSection();
  await AiMetricsData({ locale });
}

async function readPerf(locale: SiteLocale = SITE_LOCALE.en) {
  const { PerfData } = await loadPerfSection();
  await PerfData({ locale });
}

async function runCron() {
  process.env.CRON_SECRET = TEST_CRON_SECRET;
  const { GET } = await loadCronRoute();
  return GET(
    new Request('http://localhost/api/psi-refresh', {
      headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
    }) as never,
  );
}

describe('the home Measured blocks are read once a day and a failure is retried within minutes', () => {
  it('keeps the eval block for a day after reading a stored eval', async () => {
    mocks.getAskMetrics.mockResolvedValue(METRICS);
    await readAsk();
    expect(new Set(lifetimes())).toEqual(new Set([DAILY]));
    expect(new Set(tags()).size).toBe(1);
  });

  it('keeps a failed eval read for minutes only, so it is never served for a day', async () => {
    const { ReadTimeoutError } = await import('@/lib/http/with-timeout');
    for (const error of [new ReadTimeoutError(), new Error('adapter offline')]) {
      mocks.cacheLife.mockClear();
      mocks.getAskMetrics.mockRejectedValue(error);
      await readAsk(SITE_LOCALE.pt);
      expect(new Set(lifetimes()), `${error.name} must retry soon`).toEqual(new Set([RETRY_SOON]));
    }
  });

  it('keeps the Lighthouse block for a day when both strategies read fresh scores', async () => {
    mocks.getScores.mockResolvedValue(FRESH_SCORES);
    await readPerf();
    expect(lifetimes()).toEqual([DAILY]);
    expect(tags()).toHaveLength(1);
  });

  it.each([
    [
      'one strategy shows its stale last-good copy',
      () => Promise.resolve({ ...FRESH_SCORES, stale: true }),
    ],
    [
      'one strategy has no scores at all',
      () => Promise.resolve({ ...FRESH_SCORES, fetchedAt: FALLBACK_FETCHED_AT }),
    ],
    ['one strategy read throws', () => Promise.reject(new Error('redis down'))],
  ])('keeps the Lighthouse block for minutes only when %s', async (_name, degraded) => {
    mocks.getScores.mockImplementation((strategy: string) =>
      strategy === 'mobile' ? degraded() : Promise.resolve(FRESH_SCORES),
    );
    await readPerf();
    expect(lifetimes()).toEqual([RETRY_SOON]);
  });

  it('tags the eval and the Lighthouse blocks apart, the same tag for both locales', async () => {
    mocks.getAskMetrics.mockResolvedValue(METRICS);
    mocks.getScores.mockResolvedValue(FRESH_SCORES);
    await readAsk(SITE_LOCALE.en);
    await readAsk(SITE_LOCALE.pt);
    const [askEn, askPt] = tags();
    mocks.cacheTag.mockClear();
    await readPerf(SITE_LOCALE.en);
    await readPerf(SITE_LOCALE.pt);
    const [perfEn, perfPt] = tags();
    expect(askEn).toBe(askPt);
    expect(perfEn).toBe(perfPt);
    expect(askEn).not.toBe(perfEn);
  });
});

describe('the PSI cron expires the cached Lighthouse block only after it stored new scores', () => {
  it.each([
    ['both strategies refreshed', [FRESH_SCORES, FRESH_SCORES]],
    ['one strategy refreshed', [FRESH_SCORES, new Error('mobile PSI failed')]],
  ] as const)('marks the Lighthouse tag stale when %s', async (_name, outcomes) => {
    for (const outcome of outcomes) {
      if (outcome instanceof Error) mocks.refreshScores.mockRejectedValueOnce(outcome);
      else mocks.refreshScores.mockResolvedValueOnce(outcome);
    }
    mocks.getScores.mockResolvedValue(FRESH_SCORES);
    await readPerf();
    const [perfTag] = tags();
    await runCron();
    expect(mocks.revalidateTag.mock.calls).toEqual([[perfTag, 'max']]);
  });

  it('leaves the cached Lighthouse block alone when no strategy stored scores', async () => {
    mocks.refreshScores.mockRejectedValue(new Error('PSI down'));
    const response = await runCron();
    expect(response.status, 'the cron ran the refresh and did not refuse the request').toBe(
      HTTP_SERVER_ERROR,
    );
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });
});
