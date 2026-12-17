import { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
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

let logs: LogSpy;
const signals: AbortSignal[] = [];

function makeRequest(question = 'Who is Erik?'): NextRequest {
  return askRequest({ question });
}

function gatedModel(before: readonly StreamPart[], after: readonly StreamPart[]) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const model = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      if (abortSignal) signals.push(abortSignal);
      return {
        stream: new ReadableStream<StreamPart>({
          async start(controller) {
            for (const chunk of before) controller.enqueue(chunk);
            abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason));
            await gate;
            try {
              for (const chunk of after) controller.enqueue(chunk);
              controller.close();
            } catch {
              return;
            }
          },
        }),
      };
    },
  });
  return { model, release };
}

async function persistedInteraction(res: Response) {
  const requestId = res.headers.get('X-Request-Id') ?? '';
  const day = new Date().toISOString().slice(0, 10);
  let record: { status: string; answer: string } | undefined;
  await vi.waitFor(async () => {
    record = (await redis.get(`ask:log:${day}:${requestId}`)) as typeof record;
    expect(record).toBeTruthy();
  });
  return record as { status: string; answer: string };
}

async function monthSpend(): Promise<number> {
  return Number(await redis.get(`ask:spend:${new Date().toISOString().slice(0, 7)}`));
}

describe('/api/ask client disconnect', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    signals.length = 0;
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('settles the budget reservation and persists the log when the reader cancels mid-answer', async () => {
    const { model, release } = gatedModel(textChunks('first chunk. '), textChunks('second chunk.'));
    upstream.current = model;

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    const reader = res.body?.getReader();
    expect(reader).toBeDefined();

    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toContain('first chunk');
    await reader?.cancel();
    release();
    const persisted = await persistedInteraction(res);

    expect(persisted.status).toBe('aborted');
    expect(persisted.answer).toContain('first chunk');
    expect(
      await monthSpend(),
      'an abort with no usage report leaves the whole reservation on the budget until the key expires',
    ).toBe(askReservationCost(ASK_MAX_OUTPUT_TOKENS));
  });

  it('keeps the input tokens and refunds the output reservation when the reader cancels before the first token', async () => {
    const { model, release } = gatedModel([], textChunks('never delivered'));
    upstream.current = model;

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    await res.body?.cancel();
    release();
    await persistedInteraction(res);

    expect(
      await monthSpend(),
      'an abort before any token left the full worst-case reservation on the budget until the key expired',
    ).toBe(
      askBudgetCost({
        billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
      }),
    );
  });

  it('aborts the upstream model call when the reader cancels', async () => {
    const { model, release } = gatedModel(textChunks('first chunk. '), textChunks('second chunk.'));
    upstream.current = model;

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    const reader = res.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    release();

    await vi.waitFor(() => expect(signals[0]?.aborted).toBe(true));
    await persistedInteraction(res);
  });
});

describe('/api/ask pseudonymisation outage', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps answering when the IP hash cannot be derived instead of throwing a 500', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { log } = await import('@/lib/log/log');
    for (const level of ['info', 'warn', 'error'] as const) {
      vi.spyOn(log, level).mockImplementation(() => undefined);
    }
    const { getRedis } = await import('@/lib/redis/redis');
    const freshRedis = getRedis() as unknown as typeof redis;
    freshRedis.recover();
    await freshRedis.flushall();
    freshRedis.failCommand('get', new Error('DEPLOY_SALT auto-resolution failed'));
    const { model } = gatedModel(textChunks('first chunk. '), textChunks('second chunk.'));
    upstream.current = model;

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());

    expect(res.status).toBe(200);
    await res.body?.cancel();
    freshRedis.recover();
    await vi.waitFor(async () => {
      const day = new Date().toISOString().slice(0, 10);
      const requestId = res.headers.get('X-Request-Id') ?? '';
      expect(await freshRedis.get(`ask:log:${day}:${requestId}`)).toBeTruthy();
    });
  });
});
