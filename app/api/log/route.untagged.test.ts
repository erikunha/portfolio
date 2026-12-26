import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const SECRET = 'cron-secret-for-tests';
const DAY = '2026-12-03';
const REPORT_AT = `${DAY}T12:00:00.000Z`;
const DIGEST_AT = '2026-12-04T05:00:00.000Z';
const WEEK_SECONDS = 604_800;
const RELEASE = 'a1b2c3d';
const MESSAGE = 'TypeError: real regression';
const OWN_STACK = 'Error: x\n    at https://www.erikunha.dev/_next/static/chunks/a.js:1:2';
const BING_UA = 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

const MARKER_KEY = `erruntag:${RELEASE}:${DAY}:${errorFingerprint({ message: MESSAGE, stack: OWN_STACK })}`;
let logs: LogSpy;
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

async function report(userAgent: string): Promise<void> {
  const { POST } = await import('@/app/api/log/route');
  await POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      body: JSON.stringify({
        level: 'error',
        release: RELEASE,
        message: MESSAGE,
        stack: OWN_STACK,
      }),
      headers: { 'Content-Type': 'application/json', 'user-agent': userAgent },
    }),
  );
}

async function digest(): Promise<{ flagged: number }> {
  const { GET } = await import('@/app/api/error-digest/route');
  const res = await GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  return ((await res.json()) as { data: { flagged: number } }).data;
}

describe('/api/log untagged marker', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(REPORT_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    const { spyOnLog } = await import('@/tests/support/log');
    logs = spyOnLog();
    vi.doMock('resend', async () =>
      (await import('@/__tests__/helpers/modules')).resendModule(send),
    );
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('marks the release, day and fingerprint when an untagged report arrives, with the record TTL', async () => {
    await report(PHONE_UA);
    expect(await redis.get(MARKER_KEY)).toBe(1);
    expect(await redis.ttl(MARKER_KEY)).toBe(WEEK_SECONDS);
  });

  it('writes no marker for a crawler report', async () => {
    await report(BING_UA);
    expect(await redis.get(MARKER_KEY)).toBeNull();
  });

  it('keeps the marker when a crawler report overwrites the newest sample afterwards', async () => {
    await report(BING_UA);
    await report(PHONE_UA);
    await report(BING_UA);
    expect(await redis.get(MARKER_KEY)).toBe(1);
  });

  it('digest lists a fingerprint whose first and newest reports are crawlers but one in between was real', async () => {
    await report(BING_UA);
    await report(PHONE_UA);
    await report(BING_UA);
    vi.setSystemTime(new Date(DIGEST_AT));
    expect((await digest()).flagged).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('digest leaves out a fingerprint reported only by crawlers', async () => {
    await report(BING_UA);
    await report(BING_UA);
    vi.setSystemTime(new Date(DIGEST_AT));
    expect((await digest()).flagged).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
