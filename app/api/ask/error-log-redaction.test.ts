import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drain } from '@/__tests__/helpers/modules';
import { failsBeforeFirstChunk, type StreamPart } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET_QUESTION = 'what is the salary expectation canary-7f3a91';
const upstream = vi.hoisted(() => ({}) as { current: MockLanguageModelV4 });

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4: Model } = await import('ai/test');
  return {
    ASK_MODEL: new Model({ doStream: async (options) => upstream.current.doStream(options) }),
  };
});

function gatewayError(message: string, statusCode: number) {
  return new APICallError({
    message,
    url: 'https://gateway.invalid/v1',
    requestBodyValues: { prompt: SECRET_QUESTION },
    statusCode,
    isRetryable: false,
  });
}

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

function ask(): NextRequest {
  return askRequest({ question: SECRET_QUESTION });
}

describe('/api/ask error logging', () => {
  let logs: LogSpy;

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

  it('logs a gateway failure as name, statusCode and message only, never the request body', async () => {
    upstream.current = failsBeforeFirstChunk(gatewayError('gateway rejected the request', 400));
    const { POST } = await import('@/app/api/ask/route');
    await drain(await POST(ask()));

    const failure = logs.error.mock.calls.find(([msg]) => msg === 'ask upstream error');
    expect(failure, 'the upstream failure must still be logged').toBeDefined();
    expect(
      JSON.stringify(logs.error.mock.calls),
      'APICallError carries requestBodyValues; serialising the error object writes the visitor prompt to the log drain',
    ).not.toContain('canary-7f3a91');
    expect(failure?.[1]).toMatchObject({
      error: {
        name: 'AI_APICallError',
        statusCode: 400,
        message: 'gateway rejected the request',
      },
    });
  });

  it('logs a mid-stream throw without the error object', async () => {
    upstream.current = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'text-start', id: 't' });
            controller.enqueue({ type: 'text-delta', id: 't', delta: 'Partial' });
          },
          pull(controller) {
            controller.error(gatewayError('stream broke', 502));
          },
        }),
      }),
    });
    const { POST } = await import('@/app/api/ask/route');
    await drain(await POST(ask()));

    expect(logs.error.mock.calls.some(([msg]) => msg === 'ask stream failed')).toBe(true);
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain('canary-7f3a91');
  });
});
