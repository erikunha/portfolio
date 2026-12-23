import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { REDIS_ENV_PAIRS } from '@/lib/redis/redis-env';
import { MS_PER_HOUR } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const PAST_THE_FAILURE_MEMORY_MS = 120_000;
let clock = Date.parse('2026-10-27T12:00:00.000Z');

const STORED = { performance: 90, accessibility: 90, bestPractices: 90, seo: 90 };

const psi = (score: number | null) => ({
  ok: true,
  json: async () => ({
    lighthouseResult: {
      categories: {
        performance: { score },
        accessibility: { score },
        'best-practices': { score },
        seo: { score },
      },
    },
  }),
});

function answerWithout(...unscored: string[]) {
  vi.stubGlobal('fetch', async (url: string) => {
    const strategy = new URL(url).searchParams.get('strategy') ?? '';
    return psi(unscored.includes(strategy) ? null : 1);
  });
}

const section = () => import('./LivePerfSection');

async function statusOf(locale: SiteLocale) {
  const { PerfData } = await section();
  const html = renderToStaticMarkup(await PerfData({ locale }));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = document.importNode(doc.body, true);
  document.createDocumentFragment().append(body);
  return within(body)
    .queryAllByRole('status')
    .map((status) => status.textContent);
}

async function reservedStatusRoom(locale: SiteLocale) {
  const { LivePerfSection } = await section();
  const html = renderToStaticMarkup(<LivePerfSection locale={locale} />);
  return /class="measured-status-slot" data-reserve="([^"]*)"/.exec(html)?.[1] ?? '';
}

beforeEach(async () => {
  await redis.flushall();
  clock += PAST_THE_FAILURE_MEMORY_MS;
  vi.useFakeTimers({ toFake: ['Date'], now: clock });
  vi.stubEnv('PSI_API_KEY', 'test-key');
  for (const { url, token } of REDIS_ENV_PAIRS) {
    vi.stubEnv(url, 'https://redis.invalid');
    vi.stubEnv(token, 'test-token');
  }
  spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LivePerfSection: one strategy without scores', () => {
  it.each([
    [
      SITE_LOCALE.en,
      'desktop',
      'desktop unavailable · its Lighthouse run could not be read; next run at 03:00 UTC.',
    ],
    [
      SITE_LOCALE.en,
      'mobile',
      'mobile unavailable · its Lighthouse run could not be read; next run at 03:00 UTC.',
    ],
    [
      SITE_LOCALE.pt,
      'desktop',
      'desktop indisponível · não foi possível ler a medição do Lighthouse; próxima às 03:00 UTC.',
    ],
    [
      SITE_LOCALE.pt,
      'mobile',
      'celular indisponível · não foi possível ler a medição do Lighthouse; próxima às 03:00 UTC.',
    ],
  ])('says in words which one is unavailable (%s, %s)', async (locale, strategy, note) => {
    answerWithout(strategy);
    expect(await statusOf(locale)).toEqual([note]);
    expect(note.length).toBeLessThanOrEqual((await reservedStatusRoom(locale)).length);
  });

  it.each([
    [
      SITE_LOCALE.en,
      "mobile unavailable · ~ stale · last good run 3h ago · today's run failed, retrying at 03:00 UTC",
    ],
    [
      SITE_LOCALE.pt,
      'celular indisponível · ~ desatualizado · última medição boa há 3h · a de hoje falhou, nova tentativa às 03:00 UTC',
    ],
  ])(
    'names the missing strategy before the age of the last good run (%s)',
    async (locale, note) => {
      await redis.set('lh:scores:last-good:desktop', {
        ...STORED,
        fetchedAt: new Date(clock - 3 * MS_PER_HOUR).toISOString(),
      });
      answerWithout('desktop', 'mobile');
      expect(await statusOf(locale)).toEqual([note]);
    },
  );

  it.each(
    [SITE_LOCALE.en, SITE_LOCALE.pt].flatMap((locale) =>
      [1, 23, 24, 7 * 24].flatMap((hours) =>
        ['desktop', 'mobile'].map((present) => [locale, hours, present] as const),
      ),
    ),
  )(
    'reserves room for the longest message (%s, %d hours, only %s)',
    async (locale, hours, present) => {
      await redis.set(`lh:scores:last-good:${present}`, {
        ...STORED,
        fetchedAt: new Date(clock - hours * MS_PER_HOUR).toISOString(),
      });
      answerWithout('desktop', 'mobile');

      const [message = ''] = await statusOf(locale);

      expect(message).toMatch(/^(desktop|mobile|celular) (unavailable|indisponível) · ~/);
      expect(message.length).toBeLessThanOrEqual((await reservedStatusRoom(locale)).length);
    },
  );

  it('gives the reason and the next run when the other run has no date', async () => {
    await redis.set('lh:scores:desktop', { ...STORED, fetchedAt: 'not-a-date' });
    answerWithout('mobile');
    expect(await statusOf(SITE_LOCALE.en)).toEqual([
      'mobile unavailable · its Lighthouse run could not be read; next run at 03:00 UTC.',
    ]);
  });

  it('says nothing when both strategies have scores', async () => {
    answerWithout();
    expect(await statusOf(SITE_LOCALE.en)).toEqual([]);
  });
});
