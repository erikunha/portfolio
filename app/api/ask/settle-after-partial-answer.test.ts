import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import {
  failsBeforeFirstChunk,
  type StreamPart,
  textChunks,
} from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { stoppedCost } from '@/features/ask/testing/stopped-cost';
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

function failingUpstream(chunks: readonly StreamPart[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => {
      const remaining = [...chunks];
      return {
        stream: new ReadableStream<StreamPart>({
          pull(controller) {
            const chunk = remaining.shift();
            if (chunk) controller.enqueue(chunk);
            else controller.error(new Error('upstream dropped'));
          },
        }),
      };
    },
  });
}

async function settleRequest() {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest({ question: 'Who is Erik?' }));
  const answer = await res.text();
  const day = new Date().toISOString().slice(0, 10);
  const requestId = res.headers.get('X-Request-Id');
  let record: { status: string; answer: string } | undefined;
  await vi.waitFor(async () => {
    record = (await redis.get(`ask:log:${day}:${requestId}`)) as typeof record;
    expect(record).toBeTruthy();
  });
  return { answer, record, day };
}

async function expectSpend(day: string, expected: number): Promise<void> {
  expect(await redis.get(`ask:spend:${day.slice(0, 7)}`)).toBe(expected);
  expect(await redis.get(`ask:spend:day:${day}`)).toBe(expected);
}

describe('/api/ask settlement when the upstream fails and usage is lost', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('keeps the reservation when answer text was already sent', async () => {
    const partial = 'Erik builds web applications.';
    upstream.current = failingUpstream(textChunks(partial));

    const { answer, record, day } = await settleRequest();

    expect(answer).toContain(partial);
    expect(record).toMatchObject({
      status: 'errored',
      answer: partial,
      inputTokens: ASK_RESERVED_INPUT_TOKENS,
      outputTokens: ASK_MAX_OUTPUT_TOKENS,
      tokensEstimated: true,
    });
    await expectSpend(day, askReservationCost(ASK_MAX_OUTPUT_TOKENS));
  });

  it('charges only reserved input when the transport drops before the first token', async () => {
    upstream.current = failingUpstream([]);

    const { record, day } = await settleRequest();

    expect(record).toMatchObject({ status: 'errored', answer: '' });
    expect(logs.error.mock.calls.map(([message]) => message)).toContain('ask stream failed');
    await expectSpend(day, stoppedCost(''));
  });

  it('refunds the whole reservation when the upstream failed before any answer text', async () => {
    upstream.current = failsBeforeFirstChunk(new Error('upstream dropped'));

    const { record, day } = await settleRequest();

    expect(record).toMatchObject({
      status: 'errored',
      answer: '',
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(record).not.toHaveProperty('tokensEstimated');
    await expectSpend(day, 0);
  });
});
