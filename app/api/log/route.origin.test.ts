import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const DAY = '2026-12-03';
const AT = `${DAY}T12:00:00.000Z`;
const REGULAR_DAY = '2026-12-04';
const DAILY_CAP = 500;
const DAY_SECONDS = 86_400;
const IAB_STACK = [
  'Error: Error invoking postMessage: Java object is gone',
  '    at iabjs://navigation_performance_logger_android:1:4821',
].join('\n');
const OWN_STACK = 'Error: x\n    at https://www.erikunha.dev/_next/static/chunks/a.js:1:2';
const BING_UA = 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';

async function report(
  message: string,
  stack: string | undefined,
  userAgent: string,
): Promise<Response> {
  const { POST } = await import('@/app/api/log/route');
  return POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      body: JSON.stringify({ level: 'error', release: 'r1', message, stack }),
      headers: { 'Content-Type': 'application/json', 'user-agent': userAgent },
    }),
  );
}

async function storedRecords(day = REGULAR_DAY): Promise<unknown[]> {
  const members = await redis.smembers(`errday:${day}`);
  return Promise.all(
    members.map((member) => {
      const [release, fingerprint] = String(member).split(':');
      return redis.get(`err:${release}:${day}:${fingerprint}`);
    }),
  );
}

describe('/api/log report origin tag and cap marker', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${REGULAR_DAY}T12:00:00.000Z`));
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('stores a foreign stack report with origin foreign', async () => {
    expect((await report('postMessage gone', IAB_STACK, PHONE_UA)).status).toBe(200);
    expect(await storedRecords()).toEqual([expect.objectContaining({ origin: 'foreign' })]);
  });

  it('stores a crawler report with origin crawler', async () => {
    await report('chunk failed', OWN_STACK, BING_UA);
    expect(await storedRecords()).toEqual([expect.objectContaining({ origin: 'crawler' })]);
  });

  it('stores an ordinary report with no origin', async () => {
    await report('real failure', OWN_STACK, PHONE_UA);
    const [record] = await storedRecords();
    expect(record).toBeDefined();
    expect(record).not.toHaveProperty('origin');
  });

  it('ignores an origin field sent by the client', async () => {
    const { POST } = await import('@/app/api/log/route');
    await POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify({
          level: 'error',
          message: 'spoof',
          stack: OWN_STACK,
          origin: 'foreign',
        }),
        headers: { 'Content-Type': 'application/json', 'user-agent': PHONE_UA },
      }),
    );
    expect((await storedRecords())[0]).not.toHaveProperty('origin');
  });

  it('records the cap under one UTC day key with a two day TTL and stores nothing', async () => {
    vi.setSystemTime(new Date(AT));
    const bucket = Math.floor(Date.now() / (DAY_SECONDS * 1000));
    await redis.set(`rl:errlog:day:global:${bucket}`, DAILY_CAP);
    const res = await report('flood', OWN_STACK, PHONE_UA);
    const second = await report('flood 2', OWN_STACK, PHONE_UA);
    expect(res.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await storedRecords(DAY)).toEqual([]);
    for (const message of ['flood', 'flood 2']) {
      const fingerprint = errorFingerprint({ message, stack: OWN_STACK });
      expect(await redis.get(`err:r1:${DAY}:${fingerprint}`)).toBeNull();
    }
    expect(await redis.get(`errcap:${DAY}`)).toBe(2);
    expect(await redis.ttl(`errcap:${DAY}`)).toBe(DAY_SECONDS * 2);
  });

  it('records no cap marker while the cap holds', async () => {
    expect((await report('fine', OWN_STACK, PHONE_UA)).status).toBe(200);
    expect(await storedRecords()).toHaveLength(1);
    expect(await redis.get(`errcap:${REGULAR_DAY}`)).toBeNull();
  });
});
