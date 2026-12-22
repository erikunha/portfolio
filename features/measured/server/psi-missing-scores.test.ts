import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', () => fakeRedisModule(redis));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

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

const PAST_FAILURE_MEMORY_MS = 3_600_000;
let clock = Date.parse('2026-06-01T00:00:00.000Z');

beforeEach(async () => {
  clock += PAST_FAILURE_MEMORY_MS;
  vi.useFakeTimers({ toFake: ['Date'], now: clock });
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  spyOnLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mockFetch.mockReset();
  delete process.env.PSI_API_KEY;
});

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
