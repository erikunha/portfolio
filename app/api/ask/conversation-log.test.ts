import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { FakePipeline, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4: Model } = await import('ai/test');
  return {
    ASK_MODEL: new Model({ doStream: async (options) => upstream.current.doStream(options) }),
  };
});
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const KV_TTL_S = 7_776_000;

function answering(): void {
  upstream.current = streamingModel([
    ...textChunks('Erik builds web applications.'),
    finishWith('stop', 'stop', { inputTokens: 2000, outputTokens: 40 }),
  ]);
}

const today = () => new Date().toISOString().slice(0, 10);
const logKeyOf = (res: Response) => `ask:log:${today()}:${res.headers.get('X-Request-Id') ?? ''}`;

const linkKeyOf = (res: Response) => `ask:conv-of:${res.headers.get('X-Request-Id') ?? ''}`;
const TURNS = `ask:turns:${CONVERSATION}`;
const sortedMembers = async (index: string) => (await redis.smembers(index)).map(String).sort();

async function ask(body: Record<string, unknown>): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest(body));
  await res.text();
  return res;
}

async function storedRecord(res: Response): Promise<Record<string, unknown>> {
  let record: unknown;
  await vi.waitFor(async () => {
    record = await redis.get(logKeyOf(res));
    expect(record).toBeTruthy();
  });
  return record as Record<string, unknown>;
}

describe('/api/ask stores each answer under its conversation', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
    answering();
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('serves the answer as UTF-8 plain text that no cache may store or sniff', async () => {
    const res = await ask({ question: 'who is erik?' });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('writes the record with its conversation id and indexes its key for the log TTL, in one transaction', async () => {
    const multi = vi.spyOn(redis, 'multi');
    const write = vi.spyOn(FakePipeline.prototype, 'set');
    const member = vi.spyOn(FakePipeline.prototype, 'sadd');
    const expiry = vi.spyOn(FakePipeline.prototype, 'expire');
    const execute = vi.spyOn(FakePipeline.prototype, 'exec');
    const res = await ask({ question: 'who is erik?', conversationId: CONVERSATION });
    const requestId = res.headers.get('X-Request-Id') ?? '';
    const index = `ask:conv:${CONVERSATION}`;

    const record = await storedRecord(res);
    expect(record).toMatchObject({ requestId, conversationId: CONVERSATION });
    expect(logKeyOf(res)).toMatch(new RegExp(`^ask:log:\\d{4}-\\d{2}-\\d{2}:${requestId}$`));
    expect(await redis.ttl(logKeyOf(res))).toBe(KV_TTL_S);
    expect(await sortedMembers(index)).toEqual([linkKeyOf(res), logKeyOf(res), TURNS]);
    expect(await redis.ttl(index)).toBe(KV_TTL_S);

    const transaction =
      write.mock.contexts[write.mock.calls.findIndex(([key]) => key === logKeyOf(res))];
    expect(multi.mock.results.map(({ value }) => value)).toContain(transaction);
    expect(member).toHaveBeenCalledWith(index, logKeyOf(res));
    expect(member.mock.contexts[member.mock.calls.findLastIndex(([key]) => key === index)]).toBe(
      transaction,
    );
    expect(expiry).toHaveBeenCalledWith(index, KV_TTL_S);
    expect(expiry.mock.contexts[expiry.mock.calls.findLastIndex(([key]) => key === index)]).toBe(
      transaction,
    );
    expect(execute.mock.contexts).toContain(transaction);
  });

  it('stores the conversation id in lower case', async () => {
    const res = await ask({
      question: 'who is erik?',
      conversationId: CONVERSATION.toUpperCase(),
    });
    await storedRecord(res);
    expect(await sortedMembers(`ask:conv:${CONVERSATION}`)).toEqual([
      linkKeyOf(res),
      logKeyOf(res),
      TURNS,
    ]);
  });

  it('keeps a request without a conversation id as a standalone record with no index', async () => {
    redis.clearCalls();
    const res = await ask({ question: 'who is erik?' });
    const record = await storedRecord(res);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(record).not.toHaveProperty('conversationId');
    const touched = redis.calls.map(({ args }) => String(args[0]));
    expect(touched).toContain(logKeyOf(res));
    expect(touched.filter((key) => key.startsWith('ask:conv:'))).toEqual([]);
  });

  it.each([
    ['a non-uuid string', 'not-a-conversation'],
    ['a number', 42],
    ['an empty string', ''],
    ['an object', { id: CONVERSATION }],
  ])('rejects %s as conversation id with 400 before reserving budget', async (_label, value) => {
    const res = await ask({ question: 'who is erik?', conversationId: value });
    expect(res.status).toBe(400);
    expect(await redis.get(`ask:spend:${new Date().toISOString().slice(0, 7)}`)).toBeNull();
    expect((upstream.current as MockLanguageModelV4).doStreamCalls).toHaveLength(0);
    expect(await redis.exists(logKeyOf(res))).toBe(0);
  });

  it('answers the invalid conversation id with the invalid body copy', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'who is erik?', conversationId: 'nope' }));
    expect(await res.json()).toEqual({ error: askErrors[SITE_LOCALE.en].invalidBody });
  });
});
