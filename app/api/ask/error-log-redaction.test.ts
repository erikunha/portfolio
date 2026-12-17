import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drain } from '@/__tests__/helpers/modules';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const SECRET_QUESTION = 'what is the salary expectation canary-7f3a91';
const streamTextMock = vi.hoisted(() => vi.fn());

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  streamTextMock.mockImplementation(actual.streamText);
  return { ...actual, streamText: streamTextMock };
});

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  const { APICallError } = await import('ai');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: 'gateway rejected the request',
          url: 'https://gateway.invalid/v1',
          requestBodyValues: { prompt: SECRET_QUESTION },
          statusCode: 400,
          isRetryable: false,
        });
      },
    }),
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
    const { POST } = await import('@/app/api/ask/route');
    await drain(await POST(ask()));

    const upstream = logs.error.mock.calls.find(([msg]) => msg === 'ask upstream error');
    expect(upstream, 'the upstream failure must still be logged').toBeDefined();
    expect(
      JSON.stringify(logs.error.mock.calls),
      'APICallError carries requestBodyValues; serialising the error object writes the visitor prompt to the log drain',
    ).not.toContain('canary-7f3a91');
    expect(upstream?.[1]).toMatchObject({
      error: {
        name: 'AI_APICallError',
        statusCode: 400,
        message: 'gateway rejected the request',
      },
    });
  });

  it('logs a mid-stream throw without the error object', async () => {
    const { APICallError } = await import('ai');
    streamTextMock.mockImplementationOnce(() => ({
      textStream: {
        [Symbol.asyncIterator]: () => ({
          next: async () => {
            throw new APICallError({
              message: 'stream broke',
              url: 'https://gateway.invalid/v1',
              requestBodyValues: { prompt: SECRET_QUESTION },
              statusCode: 502,
            });
          },
          return: async () => ({ done: true, value: undefined }),
        }),
      },
      usage: Promise.reject(new Error('no usage')),
      finishReason: Promise.resolve('error'),
    }));
    const { POST } = await import('@/app/api/ask/route');
    await drain(await POST(ask()));

    expect(logs.error.mock.calls.some(([msg]) => msg === 'ask stream failed')).toBe(true);
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain('canary-7f3a91');
  });
});
