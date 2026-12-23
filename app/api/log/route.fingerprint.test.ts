import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const RELEASE = 'abc1234';
const WEEK_SECONDS = 604_800;
const REPORT_AT = '2026-11-17T12:00:00.000Z';
const DAY = '2026-11-17';
const recordKey = (message: string): string =>
  `err:${RELEASE}:${DAY}:${errorFingerprint({ message })}`;
const countKey = (message: string): string => recordKey(message).replace(/^err:/, 'errn:');
let logSpy: ReturnType<typeof spyOnLog>;

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

function post(body: Record<string, unknown>): Promise<Response> {
  return import('@/app/api/log/route').then(({ POST }) =>
    POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify({ level: 'error', release: RELEASE, ...body }),
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

describe('/api/log fingerprint dedupe', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    logSpy = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(REPORT_AT));
  });

  afterEach(() => {
    logSpy.restore();
    vi.useRealTimers();
  });

  it('writes the first record of a fingerprint with SET NX under a key that ends in the fingerprint', async () => {
    const res = await post({ message: 'boom' });
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('boom'))).toMatchObject({ message: 'boom' });
    expect(await redis.ttl(recordKey('boom'))).toBe(WEEK_SECONDS);
    expect(await redis.get(countKey('boom'))).toBeNull();
  });

  it('counts a repeat of the same fingerprint instead of storing a second record', async () => {
    expect((await post({ message: 'boom' })).status).toBe(200);
    const first = await redis.get(recordKey('boom'));
    const res = await post({ message: 'boom' });
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('boom'))).toEqual(first);
    expect(await redis.get(countKey('boom'))).toBe(1);
    expect(await redis.ttl(countKey('boom'))).toBe(WEEK_SECONDS);
  });

  it('files two different messages under two keys', async () => {
    await post({ message: 'boom' });
    await post({ message: 'bang' });
    expect(await redis.get(recordKey('boom'))).toMatchObject({ message: 'boom' });
    expect(await redis.get(recordKey('bang'))).toMatchObject({ message: 'bang' });
    expect(await redis.smembers(`errday:${DAY}`)).toHaveLength(2);
  });

  it('answers 200 when the counter write fails after the record was stored', async () => {
    expect((await post({ message: 'boom' })).status).toBe(200);
    const first = await redis.get(recordKey('boom'));
    redis.failCommand('incr', new Error('kv down'));
    const res = await post({ message: 'boom' });
    expect(res.status).toBe(200);
    expect(await redis.get(recordKey('boom'))).toEqual(first);
    expect(await redis.get(countKey('boom'))).toBeNull();
    expect(logSpy.warn).toHaveBeenCalledWith(
      'error-log repeat counter failed, record already stored',
      expect.objectContaining({ err: expect.any(Error) }),
    );
  });
});
