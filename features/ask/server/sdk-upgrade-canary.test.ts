import { Redis } from '@upstash/redis';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { createAskStream } from '@/features/ask/server/stream';
import { finishWith, type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { FakeRedis } from '@/tests/support/fake-redis';

const DELTA_GAP_MS = 9_000;
const PAST_THE_WHOLE_ANSWER_MS = 60_000;
const RESERVED = 1_000;
const BUDGET_KEY = 'ask:spend:canary';
const DECISION = 'see docs/decisions/2026-11.md, entry 2026-11-19 about streamText timeouts';

const held = { model: undefined as unknown };

Object.assign(globalThis, {
  AI_SDK_DEFAULT_PROVIDER: { languageModel: () => held.model },
});

const redis = new FakeRedis();

function failsAfter(chunks: readonly StreamPart[], error: Error): MockLanguageModelV4 {
  const queued = [...chunks];
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream<StreamPart>({
        pull(controller) {
          const chunk = queued.shift();
          if (chunk) controller.enqueue(chunk);
          else controller.error(error);
        },
      }),
    }),
  });
}

function trickles(words: readonly string[], gapMs: number): MockLanguageModelV4 {
  const chunks = [...textChunks(...words), finishWith('stop')];
  const opening = chunks.slice(0, 2);
  const deltas = chunks.slice(2, words.length + 1);
  const closing = chunks.slice(words.length + 1);
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          for (const chunk of opening) controller.enqueue(chunk);
          const timer = setInterval(() => {
            for (const chunk of deltas.splice(0, 1)) controller.enqueue(chunk);
            if (deltas.length > 0) return;
            clearInterval(timer);
            for (const chunk of closing) controller.enqueue(chunk);
            controller.close();
          }, gapMs);
          abortSignal?.addEventListener('abort', () => {
            clearInterval(timer);
            controller.error(abortSignal.reason);
          });
        },
      }),
    }),
  });
}

function fireDeadlinesOnTheFakeClock(): void {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const deadline = new AbortController();
    setTimeout(() => deadline.abort(new DOMException('deadline', 'TimeoutError')), ms);
    return deadline.signal;
  });
}

function askStream(model: MockLanguageModelV4, requestId: string) {
  held.model = model;
  return createAskStream({
    requestId,
    ipHash: 'hash',
    startedAt: Date.now(),
    question: 'q',
    fullQuestion: 'q',
    answerLocale: 'en',
    reserved: RESERVED,
    budgetKey: BUDGET_KEY,
    dailyKey: BUDGET_KEY,
  });
}

describe('AI SDK upgrade canaries, through the real streamText', () => {
  beforeEach(async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.invalid');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
    vi.spyOn(Redis, 'fromEnv').mockReturnValue(redis as unknown as Redis);
    await redis.flushall();
    await redis.set(BUDGET_KEY, RESERVED);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ends the visitor stream with the interrupted copy when the usage promise rejects, and keeps the reservation', async () => {
    const answer = textChunks('Erik builds ').slice(0, -1);
    const stream = askStream(failsAfter(answer, new Error('connection reset')), 'req-usage');

    const body = await new Response(stream.readable).text();
    await stream.settle();

    expect(body, DECISION).toBe(`Erik builds ${STREAM_ERR_SENTINEL}${askErrors.en.interrupted}`);
    const day = new Date().toISOString().slice(0, 10);
    expect(await redis.get(`ask:log:${day}:req-usage`), DECISION).toMatchObject({
      status: 'errored',
      reason: 'stream-error',
      answer: 'Erik builds ',
    });
    expect(await redis.get(BUDGET_KEY), DECISION).toBe(RESERVED);
  });

  it('ends the visitor stream with the cut text and the interrupted copy when the request deadline puts an abort part in the stream', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    fireDeadlinesOnTheFakeClock();
    const words = ['one ', 'two ', 'three ', 'four ', 'five ', 'six '];
    const stream = askStream(trickles(words, DELTA_GAP_MS), 'req-abort');

    const body = new Response(stream.readable).text();
    await vi.advanceTimersByTimeAsync(PAST_THE_WHOLE_ANSWER_MS);

    expect(await body, DECISION).toBe(
      `one two three four ${STREAM_ERR_SENTINEL}${askErrors.en.interrupted}`,
    );
    const settled = stream.settle();
    await vi.advanceTimersByTimeAsync(PAST_THE_WHOLE_ANSWER_MS);
    await settled;
    const day = new Date().toISOString().slice(0, 10);
    expect(await redis.get(`ask:log:${day}:req-abort`), DECISION).toMatchObject({
      status: 'errored',
      reason: 'interrupted',
      answer: 'one two three four ',
    });
  });
});
