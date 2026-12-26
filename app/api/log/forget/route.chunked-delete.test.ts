import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askLogDatesInTtl } from '@/features/ask/server/interaction-log';
import { askRequest } from '@/features/ask/testing/ask-route';

const TARGET = '11111111-2222-4333-8444-555555555555';
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const TARGET_KEY = `ask:log:2026-11-12:${TARGET}`;
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const MEMBER_COUNT = 250;
const NOW = new Date('2026-11-13T12:00:00.000Z');

function member(index: number): string {
  const suffix = String(index).padStart(12, '0');
  return `ask:log:2026-11-10:00000000-0000-4000-8000-${suffix}`;
}

async function forget(): Promise<Response> {
  const { POST } = await import('@/app/api/log/forget/route');
  return POST(askRequest({ requestId: TARGET }, { url: 'http://localhost/api/log/forget' }));
}

describe('/api/log/forget on a large conversation', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    spyOnLog();
    await redis.set(TARGET_KEY, { requestId: TARGET, conversationId: CONVERSATION });
    for (let i = 0; i < MEMBER_COUNT; i += 1) await redis.sadd(INDEX_KEY, member(i));
    redis.clearCalls();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('splits the delete into several calls and still deletes every key', async () => {
    const res = await forget();

    expect(res.status).toBe(200);
    expect(redis.callsOf('del').length).toBeGreaterThan(1);
    const deleted = redis
      .callsOf('del')
      .flatMap((c) => c.args)
      .map(String);
    for (let i = 0; i < MEMBER_COUNT; i += 1) expect(deleted).toContain(member(i));
    expect(deleted).toContain(INDEX_KEY);
    expect(deleted).toContain(`contact:msg:${TARGET}`);
    expect(new Set(deleted).size).toBe(deleted.length);
  });

  it('sends no empty delete when the keys fill the calls exactly', async () => {
    const total = 200;
    const indexContactAndLinkKeys = 3;
    const members = total - askLogDatesInTtl(NOW).length - indexContactAndLinkKeys;
    await redis.del(INDEX_KEY);
    for (let i = 0; i < members; i += 1) await redis.sadd(INDEX_KEY, member(i));
    redis.clearCalls();

    expect((await forget()).status).toBe(200);

    const sizes = redis.callsOf('del').map((call) => call.args.length);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(total);
    expect(sizes).not.toContain(0);
  });
});
