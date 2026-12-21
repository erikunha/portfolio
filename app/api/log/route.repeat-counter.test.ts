import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorFingerprint } from '@/lib/errors/error-fingerprint';
import { FakePipeline, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const RELEASE = 'abc1234';
const WEEK_SECONDS = 604_800;
const DAY = '2026-12-03';
const PAYLOAD = { level: 'error', release: RELEASE, message: 'boom' };
const TAIL = `${RELEASE}:${DAY}:${errorFingerprint(PAYLOAD)}`;
const RECORD_KEY = `err:${TAIL}`;
const COUNT_KEY = `errn:${TAIL}`;
let logs: LogSpy;

function post(): Promise<Response> {
  return import('@/app/api/log/route').then(({ POST }) =>
    POST(
      new NextRequest('http://localhost/api/log', {
        method: 'POST',
        body: JSON.stringify(PAYLOAD),
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

describe('/api/log repeat counter', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DAY}T12:00:00Z`));
    const { spyOnLog } = await import('@/tests/support/log');
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('increments and sets the TTL in one transaction', async () => {
    await post();
    const multi = vi.spyOn(redis, 'multi');
    const increment = vi.spyOn(FakePipeline.prototype, 'incr');
    const expiry = vi.spyOn(FakePipeline.prototype, 'expire');
    const execute = vi.spyOn(FakePipeline.prototype, 'exec');
    const res = await post();
    expect(res.status).toBe(200);
    expect(multi).toHaveBeenCalledTimes(2);
    expect(increment).toHaveBeenCalledWith(COUNT_KEY);
    expect(expiry).toHaveBeenCalledWith(COUNT_KEY, WEEK_SECONDS);
    const transaction =
      increment.mock.contexts[increment.mock.calls.findIndex(([key]) => key === COUNT_KEY)];
    expect(multi.mock.results.some(({ value }) => value === transaction)).toBe(true);
    expect(expiry.mock.contexts[expiry.mock.calls.findIndex(([key]) => key === COUNT_KEY)]).toBe(
      transaction,
    );
    expect(execute.mock.contexts).toContain(transaction);
    expect(await redis.get(COUNT_KEY)).toBe(1);
    expect(await redis.ttl(COUNT_KEY)).toBe(WEEK_SECONDS);
  });

  it('keys the counter next to the stored record', async () => {
    await post();
    await post();
    expect(await redis.get(RECORD_KEY)).toMatchObject(PAYLOAD);
    expect(await redis.get(COUNT_KEY)).toBe(1);
  });

  it('answers 200 and warns when only the counter transaction fails', async () => {
    await post();
    redis.failCommand('incr', new Error('kv down'));
    const res = await post();
    redis.recover();
    expect(res.status).toBe(200);
    expect(await redis.get(RECORD_KEY)).toMatchObject(PAYLOAD);
    expect(await redis.get(COUNT_KEY)).toBeNull();
    expect(logs.warn).toHaveBeenCalledWith(
      'error-log repeat counter failed, record already stored',
      expect.anything(),
    );
  });

  it('still answers 503 when the record write itself fails', async () => {
    redis.failCommand('set', new Error('kv down'));
    const res = await post();
    redis.recover();
    expect(res.status).toBe(503);
    expect(await redis.get(RECORD_KEY)).toBeNull();
    expect(await redis.get(COUNT_KEY)).toBeNull();
    expect(logs.error).toHaveBeenCalledWith('error-log KV write failed', expect.anything());
  });

  it('opens no counter transaction for the first record of a fingerprint', async () => {
    const multi = vi.spyOn(redis, 'multi');
    const res = await post();
    expect(res.status).toBe(200);
    expect(await redis.get(RECORD_KEY)).toMatchObject(PAYLOAD);
    expect(await redis.get(COUNT_KEY)).toBeNull();
    expect(multi).toHaveBeenCalledOnce();
  });
});
