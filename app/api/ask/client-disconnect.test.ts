import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import { LEAK_MARKERS } from '@/features/ask/server/output-guard';
import { askBudgetCost } from '@/features/ask/server/usage';
import {
  type StreamPart,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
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

const WATCHDOG_MS = 15_000;
const USAGE_WAIT_MS = 1_000;
const PAST_USAGE_DEADLINE_MS = 2 * USAGE_WAIT_MS;
const RETRY_AT_ONCE_MS = 1;
const RETRY_AFTER_THE_WATCHDOG_MS = 20_000;
const PARTIAL_DELTA = 'partial answer. ';
const OPEN_TEXT = textChunks(PARTIAL_DELTA).slice(0, -1);
const INPUT_ONLY_COST = askBudgetCost({
  billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
});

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

function overloadedThenStalled(retryAfterMs: number, stalledOutput: readonly StreamPart[]) {
  const overloaded = streamingModel([
    {
      type: 'error',
      error: new APICallError({
        message: 'overloaded',
        url: 'https://gateway.test',
        requestBodyValues: {},
        statusCode: 529,
        isRetryable: true,
        responseHeaders: { 'retry-after-ms': String(retryAfterMs) },
      }),
    },
  ]);
  const stalled = stallsAfter(stalledOutput);
  const model: MockLanguageModelV4 = new MockLanguageModelV4({
    doStream: async (options) =>
      (model.doStreamCalls.length === 1 ? overloaded : stalled).doStream(options),
  });
  return model;
}

async function askUntilJustBeforeTheWatchdog(model: MockLanguageModelV4, lastOutputAtMs = 0) {
  upstream.current = model;
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(makeRequest());
  const body = res.text();
  await vi.advanceTimersByTimeAsync(lastOutputAtMs + WATCHDOG_MS - 1);
  return { res, body };
}

async function settledInteraction(res: Response) {
  await vi.advanceTimersByTimeAsync(PAST_USAGE_DEADLINE_MS);
  return persistedInteraction(res);
}

describe('/api/ask upstream abort when the answer ends before the model call', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    {
      attempt: 'the first attempt stalls after output',
      model: () => stallsAfter(OPEN_TEXT),
      calls: 1,
      lastOutputAtMs: 0,
      cost: askReservationCost(ASK_MAX_OUTPUT_TOKENS),
    },
    {
      attempt: 'the first attempt stalls before output',
      model: () => stallsAfter([]),
      calls: 1,
      lastOutputAtMs: 0,
      cost: INPUT_ONLY_COST,
    },
    {
      attempt: 'a retried attempt stalls after output',
      model: () => overloadedThenStalled(RETRY_AT_ONCE_MS, OPEN_TEXT),
      calls: 2,
      lastOutputAtMs: RETRY_AT_ONCE_MS,
      cost: askReservationCost(ASK_MAX_OUTPUT_TOKENS),
    },
    {
      attempt: 'a retried attempt stalls before output',
      model: () => overloadedThenStalled(RETRY_AT_ONCE_MS, []),
      calls: 2,
      lastOutputAtMs: 0,
      cost: INPUT_ONLY_COST,
    },
  ])('aborts the model call when the watchdog fires and $attempt', async (scenario) => {
    const model = scenario.model();
    const { res } = await askUntilJustBeforeTheWatchdog(model, scenario.lastOutputAtMs);
    const signal = model.doStreamCalls.at(-1)?.abortSignal;
    expect(model.doStreamCalls).toHaveLength(scenario.calls);
    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    expect(signal?.aborted).toBe(true);
    expect((await settledInteraction(res)).status).toBe('errored');
    expect(await monthSpend()).toBe(scenario.cost);
  });

  it('starts no further attempt when the watchdog fires during a retry delay', async () => {
    const model = overloadedThenStalled(RETRY_AFTER_THE_WATCHDOG_MS, OPEN_TEXT);
    const { res } = await askUntilJustBeforeTheWatchdog(model);

    await vi.advanceTimersByTimeAsync(RETRY_AFTER_THE_WATCHDOG_MS);

    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(true);
    expect((await settledInteraction(res)).status).toBe('errored');
    expect(await monthSpend()).toBe(INPUT_ONLY_COST);
  });

  it('keeps the reservation when the provider reported an error before output and then stalled', async () => {
    const model = stallsAfter([{ type: 'error', error: new Error('rejected mid-stream') }]);
    const { res } = await askUntilJustBeforeTheWatchdog(model);

    await vi.advanceTimersByTimeAsync(1);

    expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(true);
    await settledInteraction(res);
    expect(await monthSpend()).toBe(askReservationCost(ASK_MAX_OUTPUT_TOKENS));
  });

  it('aborts the model call once the usage wait expires after the output guard ends the answer', async () => {
    const model = stallsAfter(textChunks(PARTIAL_DELTA, LEAK_MARKERS[0] ?? '').slice(0, -1));
    upstream.current = model;
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());

    await res.text();
    await vi.advanceTimersByTimeAsync(USAGE_WAIT_MS);

    expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(true);
    expect((await settledInteraction(res)).status).toBe('errored');
    expect(await monthSpend()).toBe(askReservationCost(ASK_MAX_OUTPUT_TOKENS));
  });
});

describe('/api/ask pseudonymisation outage', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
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
