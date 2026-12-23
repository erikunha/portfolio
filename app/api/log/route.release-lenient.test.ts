import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const DAY = '2026-12-03';

const UNKNOWN_SEGMENT = 'unknown';
const OVERSIZED_RELEASE = 'r'.repeat(41);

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

describe('/api/log with a release the server cannot accept', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DAY}T12:00:00Z`));
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function storedRecord(): Promise<Record<string, unknown>> {
    const members = await redis.smembers(`errday:${DAY}`);
    expect(members).toHaveLength(1);
    const [release, fingerprint] = String(members[0]).split(':');
    expect(release).toBe(UNKNOWN_SEGMENT);
    const record = await redis.get(`err:${release}:${DAY}:${fingerprint}`);
    expect(record).not.toBeNull();
    return record as Record<string, unknown>;
  }

  it.each([
    ['a colon', 'a:b'],
    ['a scan wildcard', 'a*'],
    ['a space', 'a b'],
    ['a character class', 'a[0-9]'],
    ['an empty string', ''],
    ['more than 40 characters', OVERSIZED_RELEASE],
  ])('stores the report with the release cleared when it has %s', async (_name, release) => {
    const res = await post({ release });
    expect(res.status).toBe(200);
    const record = await storedRecord();
    expect('release' in record).toBe(false);
    expect(record.message).toBe('boom');
  });

  it('stores a report whose release is not a string with the release cleared', async () => {
    const res = await post({ release: 42 });
    expect(res.status).toBe(200);
    expect(await storedRecord()).not.toHaveProperty('release');
  });

  it('still refuses a report that has no message', async () => {
    const res = await post({ message: '', release: 'a:b' });
    expect(res.status).toBe(400);
    expect(await redis.smembers(`errday:${DAY}`)).toEqual([]);
  });
});
