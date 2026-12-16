import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP = 'd'.repeat(16);
const store = new Map<string, unknown>();
const sscan = vi.fn();
const pipeSet = vi.fn();
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({
    sscan,
    mget: async (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
    pipeline: () => {
      const pipe = {
        set: (...args: unknown[]) => {
          pipeSet(...args);
          return pipe;
        },
        exec: async () => [],
      };
      return pipe;
    },
  }),
}));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

async function run(): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

const flaggedOf = async (res: Response): Promise<number> =>
  ((await res.json()) as { data: { flagged: number } }).data.flagged;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  store.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(RUN_AT));
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('GET /api/error-digest newest sample', () => {
  it('lists a fingerprint whose first record is tagged but whose newest sample is not', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    store.set(`err:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'crawler' });
    store.set(`errlast:r1:${DAY}:${FP}`, { message: 'chunk failed' });
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint whose first record and newest sample are both tagged', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP}`]]);
    store.set(`err:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'crawler' });
    store.set(`errlast:r1:${DAY}:${FP}`, { message: 'chunk failed', origin: 'foreign' });
    const res = await run();
    expect(await flaggedOf(res)).toBe(0);
  });
});
