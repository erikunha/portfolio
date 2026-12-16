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

const TAGGED = { message: 'chunk failed', origin: 'crawler' };
const UNTAGGED = { message: 'chunk failed' };
const MANY_REPORTS = 50;

function seedRelease(release: string, record: object, repeats?: number): void {
  store.set(`err:${release}:${DAY}:${FP}`, record);
  store.set(`errlast:${release}:${DAY}:${FP}`, record);
  if (repeats !== undefined) store.set(`errn:${release}:${DAY}:${FP}`, repeats);
}

describe('GET /api/error-digest tagging across releases', () => {
  it.each([
    ['tagged release scanned first', ['r0', 'r1']],
    ['tagged release scanned last', ['r1', 'r0']],
  ])('lists a fingerprint with an untagged release when the %s', async (_name, order) => {
    sscan.mockResolvedValue(['0', order.map((release) => `${release}:${FP}`)]);
    seedRelease('r0', TAGGED);
    seedRelease('r1', UNTAGGED, MANY_REPORTS);
    const res = await run();
    expect(await flaggedOf(res)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('leaves out a fingerprint whose every release is tagged', async () => {
    sscan.mockResolvedValue(['0', [`r0:${FP}`, `r1:${FP}`]]);
    seedRelease('r0', TAGGED);
    seedRelease('r1', TAGGED);
    const res = await run();
    expect(await flaggedOf(res)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
