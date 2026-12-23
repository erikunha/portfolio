import { streamText } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { stallsAfter, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const PARTIAL_ANSWER = 'partial answer';
const NATIVE_TIMEOUT_MS = 300;
const PAST_THE_WATCHDOG_MS = 20_000;

function stalledAfterFirstChunk() {
  return stallsAfter(textChunks(PARTIAL_ANSWER).slice(0, -1));
}

vi.mock('@/features/ask/server/model', () => ({ ASK_MODEL: stalledAfterFirstChunk() }));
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

describe('a stalled upstream with the real AI SDK', () => {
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

  it('is reported by the SDK timeout option only through finishReason, never through onError or textStream', async () => {
    const errors: unknown[] = [];
    const result = streamText({
      model: stalledAfterFirstChunk(),
      prompt: 'x',
      timeout: { chunkMs: NATIVE_TIMEOUT_MS },
      onError: ({ error }) => errors.push(error),
    });

    let text = '';
    const pump = (async () => {
      for await (const chunk of result.textStream) text += chunk;
    })();
    await vi.advanceTimersByTimeAsync(NATIVE_TIMEOUT_MS);
    await pump;

    expect(text).toBe(PARTIAL_ANSWER);
    expect(
      errors,
      'the native timeout calls neither onError nor throws from textStream: the pump would close a cut answer as completed, so the app watchdog cannot be dropped for timeout.chunkMs',
    ).toEqual([]);
    await expect(result.finishReason).rejects.toThrow(/timeout/i);
  });

  it('still ends the visitor stream with the interrupted copy and an errored log row', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');
    const day = new Date().toISOString().slice(0, 10);
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    const pump = readBody(res);
    await vi.advanceTimersByTimeAsync(PAST_THE_WATCHDOG_MS);
    const body = await pump;

    expect(body).toBe(
      `${PARTIAL_ANSWER}${STREAM_ERR_SENTINEL}${askErrors[SITE_LOCALE.en].interrupted}`,
    );
    const requestId = res.headers.get('X-Request-Id');
    await vi.waitFor(async () => {
      expect(await redis.get(`ask:log:${day}:${requestId}`)).toMatchObject({
        status: 'errored',
        answer: PARTIAL_ANSWER,
      });
    });
    const expected = askReservationCost(ASK_MAX_OUTPUT_TOKENS);
    expect(await redis.get(`ask:spend:${day.slice(0, 7)}`)).toBe(expected);
    expect(await redis.get(`ask:spend:day:${day}`)).toBe(expected);
  });
});
