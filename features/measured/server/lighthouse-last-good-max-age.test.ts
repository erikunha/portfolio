import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECOND_MS = 1000;
const LAST_GOOD_MAX_AGE_S = 7 * 24 * 3600;
const LAST_GOOD_KEY = 'lh:scores:last-good:desktop';
const WRITTEN_AT_MS = Date.UTC(2026, 11, 1, 3, 0, 0);

const clock = { now: WRITTEN_AT_MS };
const store = new Map<string, { value: unknown; expiresAt: number }>();

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<void> | void) => void task(),
}));

vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({
    get: vi.fn(async (key: string) => {
      const entry = store.get(key);
      if (!entry || clock.now >= entry.expiresAt) return null;
      return entry.value;
    }),
    set: vi.fn(async (key: string, value: unknown, opts?: { ex?: number }) => {
      store.set(key, {
        value,
        expiresAt: opts?.ex === undefined ? Number.POSITIVE_INFINITY : clock.now + opts.ex * 1000,
      });
      return 'OK';
    }),
  }),
}));

vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

const psiOk = () => ({
  ok: true,
  json: async () => ({
    lighthouseResult: {
      categories: {
        performance: { score: 0.97 },
        accessibility: { score: 1 },
        'best-practices': { score: 0.95 },
        seo: { score: 1 },
      },
    },
  }),
});

async function scoresAt(ageMs: number) {
  vi.resetModules();
  clock.now = WRITTEN_AT_MS + ageMs;
  mockFetch.mockReset();
  mockFetch.mockRejectedValue(new Error('psi down'));
  const lighthouse = await import('@/features/measured/server/lighthouse-scores');
  lighthouse.__setNowForTest(() => clock.now);
  return { scores: await lighthouse.getScores('desktop'), lighthouse };
}

beforeEach(async () => {
  store.clear();
  clock.now = WRITTEN_AT_MS;
  process.env.PSI_API_KEY = 'test-key';
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(psiOk());
  vi.resetModules();
  const { refreshScores } = await import('@/features/measured/server/lighthouse-scores');
  await refreshScores('desktop');
});

afterEach(() => {
  delete process.env.PSI_API_KEY;
});

describe('the last-good Lighthouse copy expires after seven days', () => {
  it('is written with a seven day expiry', () => {
    expect(store.get(LAST_GOOD_KEY)?.expiresAt).toBe(WRITTEN_AT_MS + LAST_GOOD_MAX_AGE_S * 1000);
  });

  it('is still served, marked stale, one second before seven days', async () => {
    const { scores } = await scoresAt(LAST_GOOD_MAX_AGE_S * 1000 - SECOND_MS);

    expect(scores).toMatchObject({ performance: 97, stale: true });
  });

  it('shows the unavailable state at seven days instead of week-old scores', async () => {
    const { scores, lighthouse } = await scoresAt(LAST_GOOD_MAX_AGE_S * 1000);

    expect(scores).toEqual(lighthouse.LIGHTHOUSE_FALLBACK);
  });
});
