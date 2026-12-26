import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MockLanguageModelV4 } from 'ai/test';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { ASK_URL } from '@/features/ask/testing/ask-route';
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

const QUESTION = 'Who is Erik?';
const OPEN_TEXT = textChunks('partial answer. ').slice(0, -1);

let logs: LogSpy;
let upstream: MockLanguageModelV4;
const modelSignals: AbortSignal[] = [];

function stallingModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      if (abortSignal) modelSignals.push(abortSignal);
      return {
        stream: new ReadableStream<StreamPart>({
          start(controller) {
            for (const chunk of OPEN_TEXT) controller.enqueue(chunk);
            abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason));
          },
        }),
      };
    },
  });
}

function askWith(signal: AbortSignal): NextRequest {
  return new NextRequest(ASK_URL, {
    method: 'POST',
    body: JSON.stringify({ question: QUESTION }),
    headers: { 'Content-Type': 'application/json' },
    signal,
  });
}

async function lockKey(): Promise<string> {
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const digest = createHash('sha256').update(QUESTION).digest('hex').slice(0, 16);
  return `ask:dedup:${await clientRateLimitKey({ headers: new Headers() })}:${digest}`;
}

async function expectAbortedAndReleased(res: Response): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const key = `ask:log:${day}:${res.headers.get('X-Request-Id')}`;
  await vi.waitFor(async () => {
    expect(await redis.get(key)).toMatchObject({ status: 'aborted' });
    expect(await redis.exists(await lockKey())).toBe(0);
  });
  expect(modelSignals.every((signal) => signal.aborted)).toBe(true);
}

describe('/api/ask cancelled request', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => upstream });
    redis.recover();
    await redis.flushall();
    modelSignals.length = 0;
    upstream = stallingModel();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('records a visitor who left when only the request signal says so', async () => {
    const visitor = new AbortController();
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askWith(visitor.signal));
    await res.body?.getReader().read();

    visitor.abort();

    await expectAbortedAndReleased(res);
  });

  it('closes the body when only the request signal says the visitor left', async () => {
    const visitor = new AbortController();
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askWith(visitor.signal));
    const reader = res.body?.getReader();
    await reader?.read();

    visitor.abort();

    await expect(reader?.read()).resolves.toMatchObject({ done: true });
  }, 2_000);

  it('records a visitor who left before the answer started', async () => {
    const visitor = new AbortController();
    const { POST } = await import('@/app/api/ask/route');
    const req = askWith(visitor.signal);
    redis.delayCommand('set', 1);
    const pending = POST(req);
    visitor.abort();

    await expectAbortedAndReleased(await pending);
  });

  it('neither calls the model nor charges a visitor who left during the checks', async () => {
    const visitor = new AbortController();
    const { POST } = await import('@/app/api/ask/route');
    const req = askWith(visitor.signal);
    redis.delayCommand('set', 1);
    const pending = POST(req);
    visitor.abort();

    const res = await pending;
    await expectAbortedAndReleased(res);

    expect(upstream.doStreamCalls).toHaveLength(0);
    const { getBudgetKey, getDailyBudgetKey } = await import('@/features/ask/server/budget');
    await vi.waitFor(async () => {
      expect(Number(await redis.get(getBudgetKey()))).toBe(0);
      expect(Number(await redis.get(getDailyBudgetKey()))).toBe(0);
    });
    expect(res.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(await res.text()).toBe('');
  });

  it('asks the platform to cancel the two routes that call the model, and only those', () => {
    const config = JSON.parse(readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
      functions?: Record<string, unknown>;
    };
    expect(config.functions).toEqual({
      'app/api/ask/route.ts': { supportsCancellation: true },
      'app/api/mcp/route.ts': { supportsCancellation: true },
    });
    for (const source of Object.keys(config.functions ?? {})) {
      expect(existsSync(path.resolve(process.cwd(), source))).toBe(true);
    }
  });
});
