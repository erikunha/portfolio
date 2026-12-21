import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-11-18T05:00:00.000Z';
const DIGEST_DAY = '2026-11-17';
const FP_A = 'a'.repeat(16);
const TOKEN = 'query-token-must-not-leak';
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

async function mailTextFor(message: string, asJson = false): Promise<string> {
  const record = { message, level: 'error' };
  const value = asJson ? JSON.stringify(record) : record;
  await redis.set(recordKey, asJson ? JSON.stringify(value) : value);
  expect(await redis.get(recordKey)).toEqual(value);
  await redis.sadd(`errday:${DIGEST_DAY}`, `r1:${FP_A}`);
  const { GET } = await import('@/app/api/error-digest/route');
  await GET(
    new NextRequest('http://localhost/api/error-digest', {
      method: 'GET',
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  return (send.mock.calls[0] as unknown as [{ text: string }])[0].text;
}

describe('GET /api/error-digest mail text', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('replaces a URL with its query string and token by a placeholder', async () => {
    const text = await mailTextFor(
      `Failed to fetch https://api.example.com/v1/items?token=${TOKEN}&u=1`,
    );
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('api.example.com');
    expect(text).toContain('Failed to fetch <url>');
  });

  it('replaces http, uppercase and several URLs in one message', async () => {
    const text = await mailTextFor(
      `HTTP://a.example/x?k=${TOKEN} then http://b.example/y?k=${TOKEN} failed`,
    );
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('example');
    expect(text.match(/<url>/g)).toHaveLength(2);
  });

  it('strips URLs from a record stored as a JSON string', async () => {
    const text = await mailTextFor(`bad ${`https://x.example/?t=${TOKEN}`}`, true);
    expect(text).not.toContain(TOKEN);
  });

  it('removes a URL before the message is cut to its length cap', async () => {
    const long = `${'w '.repeat(75)}https://x.example/?t=${TOKEN}`;
    const text = await mailTextFor(long);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('https');
  });

  it('keeps a message without a URL unchanged', async () => {
    const text = await mailTextFor('x is undefined at render');
    expect(text).toContain('x is undefined at render');
    expect(text).not.toContain('<url>');
  });
});
