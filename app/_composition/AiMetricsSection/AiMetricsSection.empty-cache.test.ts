import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';

const RETRY_SOON = 'minutes';
const DAILY = 'days';

const mocks = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  getAskMetrics: vi.fn(),
}));

vi.mock('next/cache', () => ({ cacheLife: mocks.cacheLife, cacheTag: mocks.cacheTag }));
vi.mock('@/features/ask/server/metrics', () => ({ getAskMetrics: mocks.getAskMetrics }));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule({}));

const METRICS = {
  evalPassRate: 0.95,
  jailbreakResistance: 1,
  p95LatencyMs: 2840,
  costPerAnswer: 0.0021,
  lastRun: '2026-12-10T05:00:00.000Z',
};

afterEach(() => {
  vi.resetModules();
  for (const mock of Object.values(mocks)) mock.mockReset();
});

async function lifetimeAfterReading(metrics: typeof METRICS | null) {
  mocks.getAskMetrics.mockResolvedValue(metrics);
  const { AiMetricsData } = await import('@/app/_composition/AiMetricsSection');
  for (const locale of Object.values(SITE_LOCALE)) await AiMetricsData({ locale });
  return [...new Set(mocks.cacheLife.mock.calls.map(([profile]) => profile))];
}

describe('the home eval block before the first eval is stored', () => {
  it('keeps the no-eval-yet render for minutes only, so the first stored eval shows without a cron revalidate', async () => {
    expect(await lifetimeAfterReading(null)).toEqual([RETRY_SOON]);
  });

  it('keeps a stored eval for a day', async () => {
    expect(await lifetimeAfterReading(METRICS)).toEqual([DAILY]);
  });
});
