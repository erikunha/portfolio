import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  finishWith,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const FORGET_URL = 'http://localhost/api/log/forget';
const HTTP_OK = 200;

const rowKey = (requestId: string) =>
  `ask:log:${new Date().toISOString().slice(0, 10)}:${requestId}`;

async function ask(question: string): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  return POST(askRequest({ question, conversationId: CONVERSATION }));
}

async function storedTurn(question: string): Promise<string> {
  const res = await ask(question);
  await readBody(res);
  const requestId = res.headers.get('X-Request-Id') ?? '';
  await vi.waitFor(async () => expect(await redis.exists(rowKey(requestId))).toBe(1));
  return requestId;
}

async function forget(requestId: string): Promise<number> {
  const { POST } = await import('@/app/api/log/forget/route');
  return (await POST(askRequest({ requestId }, { url: FORGET_URL }))).status;
}

describe('forgetting by the number of a turn that has no stored record', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', {
      specificationVersion: 'v4',
      languageModel: () =>
        streamingModel([...textChunks('An answer.'), finishWith('stop', 'stop')]),
    });
    redis.recover();
    await redis.flushall();
    spyOnLog();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('deletes the earlier questions when the latest record was never written', async () => {
    const earlier = await storedTurn('Who is Erik?');
    const latest = await storedTurn('Where does Erik work?');
    await redis.del(rowKey(latest));

    expect(await forget(latest)).toBe(HTTP_OK);

    expect(await redis.exists(rowKey(earlier))).toBe(0);
    expect(await redis.exists(`ask:conv-of:${latest}`)).toBe(0);
  });

  it('deletes the earlier questions while the latest answer is still being written', async () => {
    const earlier = await storedTurn('Who is Erik?');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', {
      specificationVersion: 'v4',
      languageModel: () => stallsAfter(textChunks('Still writing.')),
    });
    const res = await ask('Where does Erik work?');
    const latest = res.headers.get('X-Request-Id') ?? '';

    expect(await forget(latest)).toBe(HTTP_OK);

    expect(await redis.exists(rowKey(earlier))).toBe(0);
    await res.body?.cancel();
  });
});
