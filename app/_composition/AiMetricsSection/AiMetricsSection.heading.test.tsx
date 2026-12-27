import { getByRole } from '@testing-library/dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { measured } from '@/content/measured';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { type AskMetrics, getAskMetrics } from '@/features/ask/server/metrics';
import { ASK_MODEL } from '@/features/ask/server/model';
import { AiMetricsData, AiMetricsSection } from './AiMetricsSection';

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('@/features/ask/server/metrics', () => ({ getAskMetrics: vi.fn() }));
vi.mock('@/features/measured/server/lighthouse-scores', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/measured/server/lighthouse-scores')>()),
  getScores: vi.fn().mockResolvedValue(null),
}));

const FRESH_RUN = '2026-11-14T23:30:00-03:00';
const OLD_RUN = '2026-11-01T05:00:00Z';
const OTHER_MODEL = 'anthropic/claude-haiku-4-5';
const INVALID_RUN = 'invalid date <time>';
const METRICS: AskMetrics = {
  evalPassRate: 0.95,
  jailbreakResistance: 1,
  p95LatencyMs: 2840,
  costPerAnswer: 0.0021,
  featureModel: ASK_MODEL,
  lastRun: FRESH_RUN,
};

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(getAskMetrics).mockReset();
});

function renderLoading(locale: SiteLocale) {
  const pending = Promise.withResolvers<null>();
  vi.mocked(getAskMetrics).mockReturnValueOnce(pending.promise);
  try {
    return renderToStaticMarkup(<AiMetricsSection locale={locale} />);
  } finally {
    pending.resolve(null);
  }
}

async function renderData(locale: SiteLocale, metrics: AskMetrics | null) {
  vi.mocked(getAskMetrics).mockResolvedValueOnce(metrics);
  return renderToStaticMarkup(await AiMetricsData({ locale }));
}

it('keeps the ASK heading stable when a result becomes stale', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));

  for (const [locale, staleLabel] of [
    [SITE_LOCALE.en, 'stale'],
    [SITE_LOCALE.pt, 'desatualizado'],
  ] as const) {
    const copy = measured[locale];
    const linkName = `ASK_EVAL.JSON ${copy.externalDisclosure}`;
    const states = [
      { state: 'loading', html: renderLoading(locale), status: copy.loading },
      { state: 'empty', html: await renderData(locale, null), status: copy.ask.pending },
      {
        state: 'fresh',
        html: await renderData(locale, METRICS),
        dateTime: FRESH_RUN,
        stamp: '2026-11-15',
      },
      {
        state: 'old',
        html: await renderData(locale, { ...METRICS, lastRun: OLD_RUN }),
        dateTime: OLD_RUN,
        stamp: '2026-11-01',
      },
      {
        state: 'stale',
        html: await renderData(locale, { ...METRICS, featureModel: OTHER_MODEL }),
        dateTime: FRESH_RUN,
        stamp: '2026-11-15',
        indicator: staleLabel,
      },
      {
        state: 'invalid',
        html: await renderData(locale, { ...METRICS, lastRun: INVALID_RUN }),
        stamp: INVALID_RUN,
        status: copy.unknownTimestamp,
      },
    ];

    const headings = states.map(({ state, html, dateTime, stamp, indicator, status }) => {
      const container = document.createElement('div');
      container.innerHTML = html;
      const heading = getByRole(container, 'heading', { level: 3, name: /^ASK_EVAL\.JSON/ });
      const link = getByRole(heading, 'link');
      const block = heading.closest('.measured-ask');
      const time = heading.querySelector('time');
      const label = `${locale} ${state}`;

      expect(link).toHaveAccessibleName(linkName);
      expect(link).toHaveAttribute(
        'href',
        'https://github.com/erikunha/portfolio/blob/main/evals/ask/runner.ts',
      );
      expect(link).toHaveAttribute('target', '_blank');
      expect(heading).toHaveAccessibleName(
        [linkName, stamp ? `eval ${stamp}` : null, indicator].filter(Boolean).join(' · '),
      );
      expect(time?.getAttribute('datetime'), label).toBe(dateTime);
      expect(time?.textContent, label).toBe(dateTime ? stamp : undefined);
      expect(heading.querySelector('.measured-status')?.textContent, label).toBe(
        indicator ? ` · ${indicator}` : undefined,
      );
      expect(block?.getAttribute('aria-busy'), label).toBe(state === 'loading' ? 'true' : null);
      expect(block?.querySelector('.measured-status-slot p')?.textContent, label).toBe(status);
      return heading;
    });

    expect
      .soft(
        headings.map((heading) => heading.getAttribute('data-reserve')),
        locale,
      )
      .toEqual(Array(states.length).fill(`ASK_EVAL.JSON · eval 0000000000 · ${staleLabel}`));
    expect
      .soft(
        headings.map((heading) => Array.from(heading.childNodes, (node) => node.nodeName)),
        locale,
      )
      .toEqual(Array(states.length).fill(['SPAN']));
  }
});
