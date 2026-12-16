import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP_TAGGED = 'a'.repeat(16);
const FP_UNTAGGED = 'b'.repeat(16);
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

const seenWrites = (): unknown[][] =>
  pipeSet.mock.calls.filter(([key]) => String(key).startsWith('errseen:'));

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

describe('GET /api/error-digest seen markers with mixed fingerprints', () => {
  it('marks only the untagged fingerprint when a tagged one shares the day', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP_TAGGED}`, `r1:${FP_UNTAGGED}`]]);
    store.set(`err:r1:${DAY}:${FP_TAGGED}`, { message: 'chunk failed', origin: 'crawler' });
    store.set(`err:r1:${DAY}:${FP_UNTAGGED}`, { message: 'real failure' });
    await run();
    expect(seenWrites()).toEqual([[`errseen:${FP_UNTAGGED}`, DAY, expect.anything()]]);
  });
});
