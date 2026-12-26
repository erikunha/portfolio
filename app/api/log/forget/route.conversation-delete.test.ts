import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const FORGET_URL = 'http://localhost/api/log/forget';
const NOW = new Date('2026-11-13T12:00:00.000Z');
const TURNS = 120;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rowKey = (n: number) => `ask:log:2026-11-13:${id(n)}`;
const linkKey = (n: number) => `ask:conv-of:${id(n)}`;

async function admit(n: number): Promise<void> {
  const { linkAskTurn } = await import('@/features/ask/server/interaction-log');
  await linkAskTurn(id(n), CONVERSATION);
}

async function settle(n: number): Promise<void> {
  const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
  await persistAskInteraction({
    requestId: id(n),
    ts: NOW.toISOString(),
    question: 'q',
    answer: 'a',
    inputTokens: 1,
    outputTokens: 1,
    durationMs: 1,
    status: 'completed',
    conversationId: CONVERSATION,
  });
}

async function storedTurn(n: number): Promise<void> {
  await admit(n);
  await settle(n);
}

async function forget(n: number): Promise<number> {
  const { POST } = await import('@/app/api/log/forget/route');
  return (await POST(askRequest({ requestId: id(n) }, { url: FORGET_URL }))).status;
}

const keysOfTurns = (turns: readonly number[]) =>
  turns.flatMap((n) => [rowKey(n), linkKey(n)]).concat(INDEX_KEY);

function failDelCall(failing: number): void {
  const del = redis.del.bind(redis);
  let calls = 0;
  vi.spyOn(redis, 'del').mockImplementation(async (...keys) => {
    calls += 1;
    if (calls === failing) throw new Error('store down');
    return del(...keys);
  });
}

describe('forgetting a whole conversation', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps no turn that settles while the members are being read', async () => {
    await storedTurn(1);
    await admit(2);
    const smembers = redis.smembers.bind(redis);
    vi.spyOn(redis, 'smembers').mockImplementationOnce(async (key) => {
      const members = await smembers(key);
      await settle(2);
      return members;
    });

    expect(await forget(1)).toBe(200);

    expect(await redis.exists(...keysOfTurns([1, 2]))).toBe(0);
  });

  it.each([1, 2, 3])(
    'finishes on the retry when delete call %i of a long conversation fails',
    async (failing) => {
      const turns = Array.from({ length: TURNS }, (_unused, index) => index + 1);
      for (const n of turns) await storedTurn(n);
      failDelCall(failing);

      expect(await forget(1)).toBe(503);
      expect(await forget(1)).toBe(200);

      expect(await redis.exists(...keysOfTurns(turns))).toBe(0);
    },
  );

  it('deletes the link of a turn that was never stored', async () => {
    await storedTurn(1);
    await admit(2);

    expect(await forget(1)).toBe(200);

    expect(await redis.exists(...keysOfTurns([1, 2]))).toBe(0);
  });

  it('leaves no link behind for a turn that is written after the forget', async () => {
    await storedTurn(1);
    expect(await forget(1)).toBe(200);

    await storedTurn(2);

    expect(await redis.exists(...keysOfTurns([2]))).toBe(0);
  });

  it('logs that a forgotten turn may remain when the marks cannot be read after its write', async () => {
    const logs = spyOnLog();
    redis.failCommand('mget', new Error('store down'));

    await settle(1);

    expect(logs.error).toHaveBeenCalledWith(
      'forget mark read failed, the written turn may outlive a forget',
      expect.objectContaining({ requestId: id(1) }),
    );
  });

  it('does not mark the conversation again when a sibling is forgotten later', async () => {
    await storedTurn(1);
    await storedTurn(2);
    await forget(1);
    await redis.del(`ask:forgotten:${CONVERSATION}`);

    expect(await forget(2)).toBe(200);

    expect(await redis.exists(`ask:forgotten:${CONVERSATION}`)).toBe(0);
  });
});
