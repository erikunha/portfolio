import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askLogDatesInTtl } from '@/features/ask/server/interaction-log';
import { askRequest } from '@/features/ask/testing/ask-route';
import { getForgetLimit } from '@/lib/rate-limit/rate-limit';

const TARGET = '11111111-2222-4333-8444-555555555555';
const SMOKE_TARGET = '00000000-0000-4000-8000-000000000000';
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const TARGET_KEY = `ask:log:2026-11-12:${TARGET}`;
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const NOW = new Date('2026-11-13T12:00:00.000Z');
const WAIT_SECONDS = 38;
const MS_PER_SECOND = 1000;
const STATUS_OK = 200;
const STATUS_TOO_MANY = 429;
const ONE_FULL_BATCH = 100;

async function forget(target: string): Promise<Response> {
  const { POST } = await import('@/app/api/log/forget/route');
  return POST(askRequest({ requestId: target }, { url: 'http://localhost/api/log/forget' }));
}

function repositoryCalls(): number {
  return redis.calls.filter(({ command }) =>
    ['del', 'mget', 'smembers', 'set', 'zrem', 'hdel'].includes(command),
  ).length;
}

describe('/api/log/forget contract against a fake repository', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    spyOnLog();
    await redis.set(TARGET_KEY, { requestId: TARGET, conversationId: CONVERSATION });
    redis.clearCalls();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('deletes the request and its conversation index through the repository on a real id', async () => {
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_OK);
    expect(await res.json()).toMatchObject({ ok: true });
    const deleted = redis
      .callsOf('del')
      .flatMap((c) => c.args)
      .map(String);
    expect(deleted).toContain(TARGET_KEY);
    expect(deleted).toContain(INDEX_KEY);
    expect(redis.callsOf('zrem').map((c) => c.args)).toContainEqual(['contact:outbox', TARGET]);
  });

  it('answers the smoke id with ok and touches no repository, so it proves no delete', async () => {
    const res = await forget(SMOKE_TARGET);

    expect(res.status).toBe(STATUS_OK);
    expect(await res.json()).toEqual({ ok: true, requestId: res.headers.get('x-request-id') });
    expect(repositoryCalls()).toBe(0);
  });

  it('refuses a rate-limited forget with a wait and deletes nothing', async () => {
    vi.spyOn(getForgetLimit(), 'limit').mockResolvedValueOnce({
      success: false,
      reset: NOW.getTime() + WAIT_SECONDS * MS_PER_SECOND,
    });
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_TOO_MANY);
    expect(res.headers.get('Retry-After')).toBe(String(WAIT_SECONDS));
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: 'rate_limited', message: expect.stringContaining('forget') },
    });
    expect(repositoryCalls()).toBe(0);
  });

  it('refuses a rate-limited forget with no predicted wait, without a Retry-After header', async () => {
    vi.spyOn(getForgetLimit(), 'limit').mockResolvedValueOnce({ success: false });
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_TOO_MANY);
    expect(res.headers.has('Retry-After')).toBe(false);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    expect(repositoryCalls()).toBe(0);
  });

  it('sends no empty delete when the keys fill exactly one batch', async () => {
    const ownKeys = askLogDatesInTtl(NOW).length;
    const indexContactAndLinkKeys = 3;
    const siblings = Array.from(
      { length: ONE_FULL_BATCH - ownKeys - indexContactAndLinkKeys },
      (_unused, i) => `ask:log:2026-11-10:00000000-0000-4000-8000-${String(i).padStart(12, '1')}`,
    );
    for (const sibling of siblings) await redis.sadd(INDEX_KEY, sibling);
    redis.clearCalls();

    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_OK);
    const batches = redis.callsOf('del').map((c) => c.args.length);
    expect(batches).toEqual([ONE_FULL_BATCH]);
  });
});
