import { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';
import {
  finishWith,
  type StreamPart,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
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

function makeFailingResult(message: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream<StreamPart>({
        pull(controller) {
          controller.error(new Error(message));
        },
      }),
    }),
  });
}

function makeRequest(question: string): NextRequest {
  return askRequest({ question });
}

let logs: LogSpy;

beforeEach(async () => {
  vi.stubEnv('ASK_ENABLED', 'true');
  redis.recover();
  await redis.flushall();
  logs = spyOnLog();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function expectSettlement(res: Response, record: Record<string, unknown>, spend: number) {
  const day = new Date().toISOString().slice(0, 10);
  const requestId = res.headers.get('X-Request-Id');
  await vi.waitFor(async () => {
    expect(await redis.get(`ask:log:${day}:${requestId}`)).toMatchObject(record);
  });
  expect(await redis.get(`ask:spend:${day.slice(0, 7)}`)).toBe(spend);
  expect(await redis.get(`ask:spend:day:${day}`)).toBe(spend);
}

const reservedInputCost = askBudgetCost({
  billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

describe('/api/ask behavioral: stream-initiation failure handling', () => {
  it('returns HTTP 200 with the generic upstream error when the stream fails to start', async () => {
    upstream.current = makeFailingResult('Request timed out after 30000ms');

    const { POST } = await import('@/app/api/ask/route');

    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);

    const body = await readBody(res);
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');
    const { askErrors } = await import('@/content/ask-errors');
    expect(body.startsWith(STREAM_ERR_SENTINEL)).toBe(true);
    expect(body, 'a raw upstream message must never reach the visitor').not.toContain('timed out');
    expect(body).toBe(`${STREAM_ERR_SENTINEL}${askErrors.en.interrupted}`);
    await expectSettlement(
      res,
      { status: 'errored', answer: '', reason: 'stream-error' },
      reservedInputCost,
    );
  });

  it.each([
    ['en', askErrors.en.interrupted],
    ['pt', askErrors.pt.interrupted],
  ] as const)(
    'words a failed stream in the visitor language (%s) and keeps the cause in the server log',
    async (locale, interrupted) => {
      const cause = 'Gateway request failed: 402 at https://ai-gateway.example/v1';
      upstream.current = makeFailingResult(cause);

      const { POST } = await import('@/app/api/ask/route');
      const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');

      const res = await POST(
        askRequest({ question: 'Who is Erik?', locale }, { headers: { 'x-site-locale': locale } }),
      );
      const body = await readBody(res);

      expect(body, 'the stream error line is the localized copy, not the exception text').toBe(
        `${STREAM_ERR_SENTINEL}${interrupted}`,
      );
      expect(body).not.toContain('ai-gateway');
      expect(logs.error).toHaveBeenCalledWith(
        'ask stream failed',
        expect.objectContaining({ error: expect.objectContaining({ message: cause }) }),
      );
      await expectSettlement(
        res,
        { status: 'errored', answer: '', reason: 'stream-error' },
        reservedInputCost,
      );
    },
  );
});

describe('/api/ask behavioral: mid-stream timeout watchdog', () => {
  it('emits STREAM_ERR_SENTINEL and closes when the stream stalls mid-flight', async () => {
    upstream.current = stallsAfter(textChunks('partial answer').slice(0, -1));

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    const { POST } = await import('@/app/api/ask/route');
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');

    const res = await POST(makeRequest('Who is Erik?'));
    expect(res.status).toBe(200);

    expect(res.body).not.toBeNull();
    const pump = readBody(res);
    await vi.advanceTimersByTimeAsync(20_000);
    const out = await pump;

    expect(out).toContain('partial answer');
    expect(out).toContain(STREAM_ERR_SENTINEL);
    expect(out, 'the watchdog reason is internal and must not reach the visitor').not.toContain(
      'mid-stream timeout',
    );
    expect(out).toContain(askErrors.en.interrupted);
    await expectSettlement(
      res,
      { status: 'errored', answer: 'partial answer', reason: 'mid-stream-timeout' },
      askReservationCost(ASK_MAX_OUTPUT_TOKENS),
    );
  });
});

describe('/api/ask behavioral: X-Request-Id response header', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it('returns X-Request-Id on the streaming success path', async () => {
    upstream.current = streamingModel([
      ...textChunks('hello'),
      finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 5 }),
    ]);

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);
    const requestId = res.headers.get('x-request-id');
    expect(requestId).not.toBeNull();
    expect(requestId).toMatch(UUID_V4);

    expect(await readBody(res)).toBe('hello');
    await expectSettlement(
      res,
      { status: 'completed', answer: 'hello' },
      askBudgetCost({
        billedInputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    );
  });

  it('returns X-Request-Id even when the stream fails to start', async () => {
    upstream.current = makeFailingResult('upstream 503');

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);
    const requestId = res.headers.get('x-request-id');
    expect(requestId).not.toBeNull();
    expect(requestId).toMatch(UUID_V4);

    expect(await readBody(res)).toContain(askErrors.en.interrupted);
    await expectSettlement(
      res,
      { status: 'errored', answer: '', reason: 'stream-error' },
      reservedInputCost,
    );
  });
});
