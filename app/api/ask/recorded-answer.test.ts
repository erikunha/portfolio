import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  finishWith,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

let logs: LogSpy;
let upstream: MockLanguageModelV4;

async function ask(): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  return POST(askRequest({ question: 'Who is Erik?' }));
}

async function recorded(res: Response): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const key = `ask:log:${day}:${res.headers.get('X-Request-Id')}`;
  let record: { answer: string } | null = null;
  await vi.waitFor(async () => {
    record = (await redis.get(key)) as { answer: string } | null;
    expect(record).toBeTruthy();
  });
  return (record as unknown as { answer: string }).answer;
}

describe('/api/ask records the answer the visitor was sent', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => upstream });
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('leaves out the half word a length cap held back', async () => {
    upstream = streamingModel([...textChunks('Erik builds interfa'), finishWith('length')]);

    const res = await ask();
    const body = await readBody(res);

    expect(body).toMatch(/^Erik builds \n\n\[answer truncated/);
    expect(await recorded(res)).toBe('Erik builds ');
  });

  it('leaves out the word still held when the visitor stopped', async () => {
    upstream = stallsAfter(textChunks('Erik builds interfa').slice(0, -1));

    const res = await ask();
    const reader = res.body?.getReader();
    const first = await reader?.read();
    await reader?.cancel();

    expect(new TextDecoder().decode(first?.value)).toBe('Erik builds ');
    expect(await recorded(res)).toBe('Erik builds ');
  });

  it('keeps the last word once the answer ends and it is sent', async () => {
    upstream = streamingModel([...textChunks('Erik builds interfaces'), finishWith('stop')]);

    const res = await ask();

    expect(await readBody(res)).toBe('Erik builds interfaces');
    expect(await recorded(res)).toBe('Erik builds interfaces');
  });
});
