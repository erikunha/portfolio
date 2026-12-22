import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';

const TARGET = '11111111-2222-4333-8444-555555555555';
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const LATER_TURN = '22222222-3333-4444-8555-666666666666';
const NOW = new Date('2026-11-13T12:00:00.000Z');

const ROW_KEY = `ask:log:2026-11-13:${TARGET}`;
function interaction(conversationId: string) {
  return {
    requestId: TARGET,
    ts: '2026-11-13T10:00:00.000Z',
    ipHash: 'h',
    question: 'q',
    answer: 'a',
    inputTokens: 1,
    outputTokens: 1,
    durationMs: 1,
    status: 'completed' as const,
    conversationId,
  };
}

describe('forget then persist for the same request', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    spyOnLog();
    redis.clearCalls();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('leaves no row and no index member when the forget lands before the write', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');

    const res = await POST(
      askRequest({ requestId: TARGET }, { url: 'http://localhost/api/log/forget' }),
    );
    await persistAskInteraction(interaction(CONVERSATION));

    expect(res.status).toBe(200);
    expect(await redis.exists(ROW_KEY, INDEX_KEY)).toBe(0);
    expect(await redis.smembers(INDEX_KEY)).toEqual([]);
  });

  it('keeps no later turn of a forgotten conversation that is written afterwards', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction(interaction(CONVERSATION));

    await POST(askRequest({ requestId: TARGET }, { url: 'http://localhost/api/log/forget' }));
    await persistAskInteraction({ ...interaction(CONVERSATION), requestId: LATER_TURN });

    expect(await redis.exists(`ask:log:2026-11-13:${LATER_TURN}`, INDEX_KEY)).toBe(0);
  });

  it('still persists a request nobody forgot', async () => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction(interaction(CONVERSATION));
    expect(await redis.get(ROW_KEY)).toMatchObject({ requestId: TARGET });
    expect(await redis.smembers(INDEX_KEY)).toContain(ROW_KEY);
  });
});
