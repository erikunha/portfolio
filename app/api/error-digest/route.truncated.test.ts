import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-11-18T05:00:00.000Z';
const DIGEST_DAY = '2026-11-17';
const PAGE_CAP = 50;
const PAGE_SIZE = 200;
const INDEX_CAP = PAGE_CAP * PAGE_SIZE;
const FP_A = 'a'.repeat(16);
const send = vi.fn(
  async (): Promise<{ data: { id: string } | null; error: { message: string } | null }> => ({
    data: { id: 'mail-id' },
    error: null,
  }),
);

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
let logs: LogSpy;

const recordKey = `err:r1:${DIGEST_DAY}:${FP_A}`;
const indexMember = `r1:${FP_A}`;
const indexKey = `errday:${DIGEST_DAY}`;
const seenKey = `errseen:${FP_A}`;

async function seedIndex(size: number, recordLast = false): Promise<void> {
  const padding = Array.from({ length: size - 1 }, (_, index) => `padding-${index}`);
  const members = recordLast ? [...padding, indexMember] : [indexMember, ...padding];
  await redis.sadd(indexKey, members[0], ...members.slice(1));
}

async function run(): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      method: 'GET',
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

async function summaryOf(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json()) as { data: Record<string, unknown> };
  return body.data;
}

const mailText = (): string => (send.mock.calls[0] as unknown as [{ text: string }])[0].text;

describe('GET /api/error-digest when the index read is cut short', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
    await redis.set(recordKey, { message: 'x is undefined', level: 'error' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    send.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('reports truncated, warns, and writes no seen markers when the cursor never returns to 0', async () => {
    await seedIndex(INDEX_CAP + 1);
    const res = await run();
    expect(res.status).toBe(200);
    expect((await summaryOf(res)).truncated).toBe(true);
    expect(logs.warn).toHaveBeenCalledOnce();
    expect(await redis.get(seenKey)).toBeNull();
  });

  it('still mails what it found and says the counts are partial', async () => {
    await seedIndex(INDEX_CAP + 1);
    await run();
    expect(send).toHaveBeenCalledOnce();
    expect(mailText()).toContain(FP_A);
    expect(mailText()).toMatch(/truncated|partial/i);
  });

  it('is not truncated when the last allowed page returns the done cursor', async () => {
    await seedIndex(INDEX_CAP, true);
    const res = await run();
    expect(redis.callsOf('sscan')).toHaveLength(PAGE_CAP);
    expect((await summaryOf(res)).truncated).toBe(false);
    expect(logs.warn).not.toHaveBeenCalled();
    expect(await redis.get(seenKey)).toBe(DIGEST_DAY);
  });

  it('reports truncated false and keeps marking fingerprints on a complete read', async () => {
    await seedIndex(1);
    const res = await run();
    expect((await summaryOf(res)).truncated).toBe(false);
    expect(await redis.get(seenKey)).toBe(DIGEST_DAY);
  });
});
