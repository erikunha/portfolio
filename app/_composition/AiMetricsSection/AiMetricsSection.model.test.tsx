import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_MODEL } from '@/features/ask/server/model';

const getAskMetricsMock = vi.fn();
vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('@/features/ask/server/metrics', () => ({ getAskMetrics: getAskMetricsMock }));

const NOW = new Date('2026-11-16T12:00:00Z');
const FRESH_RUN = '2026-11-15T05:00:00Z';
const YEARS_OLD_RUN = '2020-01-01T05:00:00Z';
const METRICS = {
  evalPassRate: 0.95,
  jailbreakResistance: 1,
  p95LatencyMs: 2840,
  costPerAnswer: 0.0021,
  lastRun: FRESH_RUN,
};

async function renderStaleIndicator(
  metrics: object,
  locale: (typeof SITE_LOCALE)[keyof typeof SITE_LOCALE] = SITE_LOCALE.en,
) {
  getAskMetricsMock.mockResolvedValue(metrics);
  const { AiMetricsData } = await import('./AiMetricsSection');
  const html = renderToStaticMarkup(await AiMetricsData({ locale }));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.querySelector('.measured-heading .measured-status')?.textContent?.trim() ?? null;
}

afterEach(() => {
  getAskMetricsMock.mockReset();
  vi.useRealTimers();
});

describe('ASK_EVAL panel: an eval of another model is labeled stale however recent it is', () => {
  it('shows no stale label for a fresh eval of the shipped model', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(await renderStaleIndicator({ ...METRICS, featureModel: ASK_MODEL })).toBeNull();
  });

  it('labels a fresh eval of an older model stale', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(
      await renderStaleIndicator({ ...METRICS, featureModel: 'anthropic/claude-haiku-4-5' }),
    ).toBe('· stale');
  });

  it('labels a fresh eval that records no model stale', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(await renderStaleIndicator(METRICS)).toBe('· stale');
  });

  it('labels a fresh eval of an older model stale in pt-BR', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(
      await renderStaleIndicator(
        { ...METRICS, featureModel: 'anthropic/claude-haiku-4-5' },
        SITE_LOCALE.pt,
      ),
    ).toBe('· desatualizado');
  });
});

describe('ASK_EVAL panel: the age of an eval never labels it stale', () => {
  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'shows no stale label in %s for a years-old eval of the shipped model',
    async (locale) => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
      expect(
        await renderStaleIndicator(
          { ...METRICS, lastRun: YEARS_OLD_RUN, featureModel: ASK_MODEL },
          locale,
        ),
      ).toBeNull();
    },
  );
});
