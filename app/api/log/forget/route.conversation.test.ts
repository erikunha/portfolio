import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);
let logs: ReturnType<typeof spyOnLog>;

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';

const TARGET = '11111111-2222-4333-8444-555555555555';
const SIBLING = '22222222-3333-4444-8555-666666666666';
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const TARGET_KEY = `ask:log:2026-11-12:${TARGET}`;
const SIBLING_KEY = `ask:log:2026-11-10:${SIBLING}`;
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const NOW = new Date('2026-11-13T12:00:00.000Z');

function record(conversationId?: unknown) {
  return {
    requestId: TARGET,
    ts: '2026-11-12T10:00:00.000Z',
    question: 'q',
    answer: 'a',
    ...(conversationId === undefined ? {} : { conversationId }),
  };
}

async function forget(requestId: string): Promise<Response> {
  const { POST } = await import('@/app/api/log/forget/route');
  return POST(askRequest({ requestId }, { url: 'http://localhost/api/log/forget' }));
}

const deletedKeys = () =>
  redis
    .callsOf('del')
    .flatMap((c) => c.args)
    .map(String);

describe('/api/log/forget deletes the whole conversation of the id it is given', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
    redis.clearCalls();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  it('given any one request id, deletes every log key of its conversation and the index', async () => {
    await redis.set(TARGET_KEY, record(CONVERSATION));
    await redis.sadd(INDEX_KEY, TARGET_KEY, SIBLING_KEY);

    const res = await forget(TARGET);

    expect(res.status).toBe(200);
    expect(redis.callsOf('smembers').map((c) => c.args)).toContainEqual([INDEX_KEY]);
    expect(deletedKeys()).toEqual(
      expect.arrayContaining([TARGET_KEY, SIBLING_KEY, INDEX_KEY, `contact:msg:${TARGET}`]),
    );
    expect(redis.callsOf('zrem').map((c) => c.args)).toContainEqual(['contact:outbox', TARGET]);
  });

  it('reads a record the store hands back as a JSON string', async () => {
    const raw = JSON.stringify(record(CONVERSATION));
    await redis.set(TARGET_KEY, JSON.stringify(raw));
    expect(await redis.mget(TARGET_KEY)).toEqual([raw]);
    await redis.sadd(INDEX_KEY, SIBLING_KEY);
    await forget(TARGET);
    expect(deletedKeys()).toEqual(expect.arrayContaining([SIBLING_KEY, INDEX_KEY]));
  });

  it('looks the record up across every date the TTL still keeps', async () => {
    await forget(TARGET);
    const looked = redis
      .callsOf('mget')
      .flatMap((c) => c.args)
      .map(String);
    expect(looked).toContain(`ask:log:2026-11-13:${TARGET}`);
    expect(looked).toContain(`ask:log:2026-08-15:${TARGET}`);
  });

  it('deletes only its own keys for a legacy record with no conversation id', async () => {
    await redis.set(TARGET_KEY, record());
    await forget(TARGET);
    expect(redis.callsOf('smembers')).toHaveLength(0);
    expect(deletedKeys()).toContain(TARGET_KEY);
    expect(deletedKeys().some((key) => key.startsWith('ask:conv:'))).toBe(false);
  });

  it('ignores a stored conversation id that is not a uuid', async () => {
    await redis.set(TARGET_KEY, record('ask:log:*'));
    await forget(TARGET);
    expect(redis.callsOf('smembers')).toHaveLength(0);
  });

  it('never deletes an index member outside the ask log key space', async () => {
    await redis.set(TARGET_KEY, record(CONVERSATION));
    await redis.sadd(INDEX_KEY, SIBLING_KEY, 'contact:outbox', 'ask:budget:2026-11');
    await forget(TARGET);
    expect(deletedKeys()).toContain(SIBLING_KEY);
    expect(deletedKeys()).not.toContain('contact:outbox');
    expect(deletedKeys()).not.toContain('ask:budget:2026-11');
  });

  it('answers 503 and deletes nothing when the lookup fails', async () => {
    redis.failCommand('mget', new Error('Upstash down'));
    const res = await forget(TARGET);
    expect(res.status).toBe(503);
    expect(redis.callsOf('del')).toHaveLength(0);
  });

  it('answers 503 when the conversation index cannot be read, so it never claims a partial delete', async () => {
    await redis.set(TARGET_KEY, record(CONVERSATION));
    redis.failCommand('smembers', new Error('Upstash down'));
    const res = await forget(TARGET);
    expect(res.status).toBe(503);
    expect(redis.callsOf('del')).toHaveLength(0);
  });

  it('answers the same envelope whether or not the id had a conversation and logs no conversation id', async () => {
    await redis.set(TARGET_KEY, record(CONVERSATION));
    await redis.sadd(INDEX_KEY, TARGET_KEY);
    const withConversation = await (await forget(TARGET)).json();

    const unknown = await (await forget(SIBLING)).json();
    expect(Object.keys(withConversation).sort()).toEqual(Object.keys(unknown).sort());
    for (const call of logs.info.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(CONVERSATION);
    }
  });

  it.each([
    ['a conversation', CONVERSATION, true, 3],
    ['no conversation', undefined, false, 1],
  ])('records what it deleted for a request with %s', async (_name, id, conversation, deleted) => {
    await redis.set(TARGET_KEY, record(id));
    if (conversation) {
      await redis.set(SIBLING_KEY, record(id));
      await redis.sadd(INDEX_KEY, TARGET_KEY, SIBLING_KEY);
    }
    await forget(TARGET);
    expect(logs.info).toHaveBeenCalledWith(expect.stringContaining('forget'), {
      requestId: expect.any(String),
      targetRequestId: TARGET,
      deleted,
      conversation,
    });
  });

  it('names the id that still needs deleting when the delete fails', async () => {
    redis.failCommand('del', new Error('Upstash down'));
    const res = await forget(TARGET);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: 'storage_unavailable', message: expect.stringContaining('storage') },
    });
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('forget'), {
      requestId: expect.any(String),
      targetRequestId: TARGET,
      err: expect.any(Error),
    });
  });

  it('still deletes, and reports it, when the tombstone cannot be written', async () => {
    await redis.set(TARGET_KEY, record());
    redis.failCommand('set', new Error('Upstash down'));
    const res = await forget(TARGET);
    expect(res.status).toBe(200);
    expect(deletedKeys()).toContain(TARGET_KEY);
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('tombstone'), {
      requestId: expect.any(String),
      err: expect.any(Error),
    });
  });

  it('keeps the smoke uuid path free of any store call', async () => {
    const res = await forget('00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(200);
    expect(redis.callsOf('mget')).toHaveLength(0);
    expect(redis.callsOf('del')).toHaveLength(0);
  });
});
