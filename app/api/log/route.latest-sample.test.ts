import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { utcDay } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const SECRET = 'cron-secret-for-tests';
const REPORT_AT = '2026-11-17T12:00:00.000Z';
const DIGEST_AT = '2026-11-18T05:00:00.000Z';
const DIGEST_DAY = '2026-11-17';
const RELEASE = 'abc1234';
const WEEK_SECONDS = 604_800;
const MAX_STORED_STACK_CHARS = 4096;
const SEEDED_URL = 'https://evil.example/login';
const REAL_URL = 'https://erikunha.dev/pt';
const SEEDED_MESSAGE = 'Cannot load chunk 1 from evil.example';
const REAL_MESSAGE = 'Cannot load chunk 2 from evil.example';
const SEEDED_STACK = 'at load (https://evil.example/app.js:1:1)';
const REAL_STACK = 'at load (https://erikunha.dev/_next/app.js:9:9)';

let logSpy: ReturnType<typeof spyOnLog>;
const send = vi.fn(
  async (): Promise<{ data: { id: string } | null; error: { message: string } | null }> => ({
    data: { id: 'mail-id' },
    error: null,
  }),
);

async function report(body: Record<string, unknown>): Promise<Response> {
  const { POST } = await import('@/app/api/log/route');
  return POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      body: JSON.stringify({ level: 'error', release: RELEASE, ...body }),
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

async function digest(): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      method: 'GET',
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

const fingerprintOf = (message: string, stack?: string): string =>
  errorFingerprint({ message, stack });
const recordKey = (message: string, stack?: string): string =>
  `err:${RELEASE}:${DIGEST_DAY}:${fingerprintOf(message, stack)}`;
const sampleKey = (message: string, stack?: string): string =>
  `errlast:${RELEASE}:${DIGEST_DAY}:${fingerprintOf(message, stack)}`;
const stored = async (key: string): Promise<Record<string, unknown>> =>
  (await redis.get(key)) as Record<string, unknown>;
const mailText = (): string => (send.mock.calls[0] as unknown as [{ text: string }])[0].text;

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

describe('latest error sample beside the first record', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logSpy = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(REPORT_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    send.mockResolvedValue({ data: { id: 'mail-id' }, error: null });
  });

  afterEach(() => {
    logSpy.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('keeps the first record and stores the newest report under its own key with the same TTL', async () => {
    await report({ message: SEEDED_MESSAGE, url: SEEDED_URL, stack: SEEDED_STACK });
    await report({ message: REAL_MESSAGE, url: REAL_URL, stack: REAL_STACK });
    expect(fingerprintOf(SEEDED_MESSAGE, SEEDED_STACK)).toBe(
      fingerprintOf(REAL_MESSAGE, REAL_STACK),
    );
    expect((await stored(recordKey(SEEDED_MESSAGE, SEEDED_STACK))).url).toBe(SEEDED_URL);
    const sample = await stored(sampleKey(SEEDED_MESSAGE, SEEDED_STACK));
    expect(sample.url).toBe(REAL_URL);
    expect(sample.message).toBe(REAL_MESSAGE);
    expect(sample.stack).toBe(REAL_STACK);
    expect(await redis.ttl(sampleKey(SEEDED_MESSAGE, SEEDED_STACK))).toBe(WEEK_SECONDS);
  });

  it('writes the sample for the first report of a fingerprint too', async () => {
    await report({ message: SEEDED_MESSAGE, url: SEEDED_URL });
    expect((await stored(sampleKey(SEEDED_MESSAGE))).url).toBe(SEEDED_URL);
  });

  it('bounds the stored sample stack', async () => {
    const stack = 's'.repeat(MAX_STORED_STACK_CHARS * 2);
    await report({ message: SEEDED_MESSAGE, stack });
    expect(String((await stored(sampleKey(SEEDED_MESSAGE, stack))).stack)).toHaveLength(
      MAX_STORED_STACK_CHARS,
    );
  });

  it('keeps one sample key per fingerprint however often it repeats', async () => {
    await report({ message: SEEDED_MESSAGE });
    await report({ message: REAL_MESSAGE });
    await report({ message: REAL_MESSAGE });
    const sampleKeys = redis
      .callsOf('set')
      .map(({ args }) => String(args[0]))
      .filter((key) => key.startsWith('errlast:'));
    expect([...new Set(sampleKeys)]).toEqual([sampleKey(SEEDED_MESSAGE)]);
    expect(await stored(sampleKey(SEEDED_MESSAGE))).toMatchObject({ message: REAL_MESSAGE });
  });

  it('shows the digest the latest message, not the first writer message', async () => {
    await report({ message: SEEDED_MESSAGE, url: SEEDED_URL });
    await report({ message: REAL_MESSAGE, url: REAL_URL });
    vi.setSystemTime(new Date(DIGEST_AT));
    await digest();
    expect(mailText()).toContain('chunk 2');
    expect(mailText()).not.toContain('chunk 1');
  });

  it('falls back to the first record when the sample has expired', async () => {
    await report({ message: SEEDED_MESSAGE });
    await redis.del(sampleKey(SEEDED_MESSAGE));
    vi.setSystemTime(new Date(DIGEST_AT));
    await digest();
    expect(mailText()).toContain('chunk 1');
  });
});

describe('what an error report stores', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
  });

  it('leaves the email address out of the message and the stack', async () => {
    const message = 'no user jane@example.com';
    await report({ message, stack: `Error: ${message}\n${REAL_STACK}` });

    const cleaned = 'no user <email>';
    const stack = `Error: ${cleaned}\n${REAL_STACK}`;
    const key = `err:${RELEASE}:${utcDay(new Date())}:${fingerprintOf(cleaned, stack)}`;
    expect(await stored(key)).toMatchObject({ message: cleaned, stack });
  });
});
