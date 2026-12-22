import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { GOLDEN_FRAMES } from '@/features/ask/testing/golden-frames';

import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

const PROVIDER_DETAIL = 'Your credit balance is too low; key sk-ant-demo rejected by gateway.eu-1';
const storedLogs = () =>
  redis.callsOf('set').filter(({ args }) => String(args[0]).startsWith('ask:log:'));

const OVERLOADED: StreamPart = {
  type: 'error',
  error: new APICallError({
    message: 'overloaded',
    url: 'https://gateway.test',
    requestBodyValues: {},
    statusCode: 529,
    isRetryable: true,
    responseHeaders: { 'retry-after-ms': '1' },
  }),
};

const upstream = vi.hoisted(() => ({ calls: 0, attempts: null as unknown[][] | null }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4, simulateReadableStream } = await import('ai/test');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async () => {
        const chunks = upstream.attempts?.[upstream.calls++] as StreamPart[] | undefined;
        if (!chunks) throw new Error(PROVIDER_DETAIL);
        return { stream: simulateReadableStream({ chunks }) };
      },
    }),
  };
});

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
describe('/api/ask when the model provider fails', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  beforeEach(async () => {
    upstream.calls = 0;
    upstream.attempts = null;
    redis.recover();
    await redis.flushall();
    spyOnLog();
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    redis.clearCalls();
  });

  it('tells the visitor the model failed instead of streaming an empty successful answer', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));

    const body = await readBody(res);

    expect(
      body,
      'the AI SDK reports a provider failure through onError and ends textStream with no text, so an unhandled failure reaches the shell as "(empty response)"',
    ).toBe(GOLDEN_FRAMES.upstreamFailure.body);
    await vi.waitFor(() => expect(storedLogs()).toHaveLength(1));
    expect(await redis.get(String(storedLogs()[0]?.args[0]))).toMatchObject({ status: 'errored' });
  });

  it('never forwards the provider error text to the visitor', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'What does Erik build?' }));

    const body = await readBody(res);

    expect(body, 'provider and billing detail must stay in the server log').not.toContain(
      'credit balance',
    );
    expect(body).not.toContain('sk-ant');
    await vi.waitFor(() => expect(storedLogs()).toHaveLength(1));
  });

  it('refunds the whole budget reservation when the provider fails before reporting any usage', async () => {
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Where does Erik work?' }));
    await readBody(res);

    await vi.waitFor(() => expect(storedLogs()).toHaveLength(1));
    const reservations = redis
      .callsOf('incrby')
      .filter(({ args }) => String(args[0]).startsWith('ask:spend:'));
    expect(reservations).toHaveLength(2);
    for (const {
      args: [key, amount],
    } of reservations) {
      expect(amount).toBeGreaterThan(0);
      expect(redis.callsOf('decrby').map((call) => call.args)).toContainEqual([key, amount]);
      expect(await redis.get(String(key))).toBe(0);
    }
  });

  it('answers from the second attempt when the first reports a retryable error before any output', async () => {
    upstream.attempts = [[OVERLOADED], textChunks('Erik is an engineer.')];
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));

    expect(await readBody(res)).toContain('Erik is an engineer.');
    expect(upstream.calls).toBe(2);
    await vi.waitFor(() => expect(storedLogs()).toHaveLength(1));
    expect(await redis.get(String(storedLogs()[0]?.args[0]))).toMatchObject({
      status: 'completed',
    });
  });

  it('stops after three attempts and records the run as errored', async () => {
    upstream.attempts = [[OVERLOADED], [OVERLOADED], [OVERLOADED], textChunks('late')];
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));

    expect(await readBody(res)).toBe(GOLDEN_FRAMES.upstreamFailure.body);
    expect(upstream.calls).toBe(3);
    await vi.waitFor(() => expect(storedLogs()).toHaveLength(1));
    expect(await redis.get(String(storedLogs()[0]?.args[0]))).toMatchObject({ status: 'errored' });
  });
});
