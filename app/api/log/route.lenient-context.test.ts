import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const MAX_DIGEST_LENGTH = 64;
const MAX_MOTION_LENGTH = 16;
const REPORT_AT = '2026-11-17T12:00:00.000Z';
const DAY = '2026-11-17';
const RECORD_KEY = `err:unknown:${DAY}:${errorFingerprint({ message: 'boom' })}`;
let logSpy: ReturnType<typeof spyOnLog>;

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

function post(body: Record<string, unknown>): Promise<Response> {
  return import('@/app/api/log/route').then(({ POST }) =>
    POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify({ level: 'error', message: 'boom', ...body }),
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

async function storedRecord(): Promise<Record<string, unknown>> {
  return (await redis.get(RECORD_KEY)) as Record<string, unknown>;
}

describe('/api/log with context fields the server cannot accept', () => {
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

  it('stores the report without an oversize digest', async () => {
    const res = await post({ digest: 'd'.repeat(MAX_DIGEST_LENGTH + 1), motion: 'on' });
    expect(res.status).toBe(200);
    const record = await storedRecord();
    expect(record.digest).toBeUndefined();
    expect(record.motion).toBe('on');
    expect(record.message).toBe('boom');
  });

  it('stores the report without an oversize motion value', async () => {
    const res = await post({ motion: 'm'.repeat(MAX_MOTION_LENGTH + 1), digest: '2918476530' });
    expect(res.status).toBe(200);
    const record = await storedRecord();
    expect(record.motion).toBeUndefined();
    expect(record.digest).toBe('2918476530');
  });

  it.each([
    ['digest', 42],
    ['motion', { on: true }],
  ])('stores the report without a %s that is not a string', async (field, value) => {
    const res = await post({ [field]: value });
    expect(res.status).toBe(200);
    expect((await storedRecord())[field]).toBeUndefined();
  });

  it('keeps a digest and a motion value at their length limits', async () => {
    const digest = 'd'.repeat(MAX_DIGEST_LENGTH);
    const motion = 'm'.repeat(MAX_MOTION_LENGTH);
    const res = await post({ digest, motion });
    expect(res.status).toBe(200);
    expect((await storedRecord()).digest).toBe(digest);
    expect((await storedRecord()).motion).toBe(motion);
  });

  it('still refuses a report whose message is missing', async () => {
    const res = await post({ message: '' });
    expect(res.status).toBe(400);
    expect(await redis.smembers(`errday:${DAY}`)).toEqual([]);
  });
});
