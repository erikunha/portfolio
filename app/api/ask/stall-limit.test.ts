import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHELL_LIMITS } from '@/content/shell-ui';
import { ASK_STALL_LIMIT_MS } from '@/features/ask/server/stream-answer';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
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

const CLIENT_LIMIT_MS = SHELL_LIMITS.requestTimeoutMs;
const SLOW_CHECKS_MS = 5_000;
const HELD_WORD_AFTER_MS = 10_000;
const JUST_BEFORE_MS = 1;

let logs: LogSpy;
let upstream: MockLanguageModelV4;
let model: ReadableStreamDefaultController<StreamPart> | undefined;

function drivenModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          model = controller;
          abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason));
        },
      }),
    }),
  });
}

function stalls(): unknown[] {
  return logs.error.mock.calls.filter(([message]) => message === 'ask stream failed');
}

async function until(reached: () => boolean): Promise<void> {
  while (!reached()) await new Promise((resolve) => setImmediate(resolve));
}

async function ask(): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  return POST(askRequest({ question: 'Who is Erik?' }));
}

describe('/api/ask stall limit', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => upstream });
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    model = undefined;
    upstream = drivenModel();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    redis.recover();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('gives up before the shell does', () => {
    expect(ASK_STALL_LIMIT_MS).toBeGreaterThan(0);
    expect(ASK_STALL_LIMIT_MS).toBeLessThan(CLIENT_LIMIT_MS);
  });

  it('counts the time its own checks took against the first answer', async () => {
    redis.delayCommand('set', SLOW_CHECKS_MS);
    const pending = ask();
    await until(() => redis.callsOf('set').length === 1);
    await vi.advanceTimersByTimeAsync(SLOW_CHECKS_MS);
    redis.recover();
    const body = readBody(await pending);

    await vi.advanceTimersByTimeAsync(CLIENT_LIMIT_MS - SLOW_CHECKS_MS - JUST_BEFORE_MS);

    expect(stalls()).toHaveLength(1);
    await expect(body).resolves.toContain('interrupted');
  });

  it('counts the quiet from the last bytes it sent, not from a word it held back', async () => {
    const res = await ask();
    const body = readBody(res);
    await vi.advanceTimersByTimeAsync(0);
    for (const part of textChunks('Erik ').slice(0, -1)) model?.enqueue(part);
    await vi.advanceTimersByTimeAsync(HELD_WORD_AFTER_MS);
    model?.enqueue({ type: 'text-delta', id: 't', delta: 'bui' });

    await vi.advanceTimersByTimeAsync(CLIENT_LIMIT_MS - HELD_WORD_AFTER_MS - JUST_BEFORE_MS);

    expect(stalls()).toHaveLength(1);
    await expect(body).resolves.toMatch(/^Erik bui.*interrupted/s);
  });
});
