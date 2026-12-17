import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drain } from '@/__tests__/helpers/modules';
import { askRequest } from '@/features/ask/testing/ask-route';

const SECRET_QUESTION = 'what is the salary expectation canary-7f3a91';
const logError = vi.fn();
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

vi.mock('@/lib/redis/redis', () => ({ hasRedisCredentials: vi.fn(() => false) }));
vi.mock('@/lib/server/client-ip', async () =>
  (await import('@/features/ask/testing/ask-route')).clientIpModule(),
);
vi.mock('@/lib/rate-limit/rate-limit', async () =>
  (await import('@/features/ask/testing/ask-route')).rateLimitModule(),
);
vi.mock('@/features/ask/server/budget', async () =>
  (await import('@/features/ask/testing/ask-route')).budgetModule(),
);
vi.mock('@/features/ask/server/dedup', async () =>
  (await import('@/features/ask/testing/ask-route')).dedupModule(),
);
vi.mock('@/features/ask/server/interaction-log', async () =>
  (await import('@/features/ask/testing/ask-route')).askLogModule(),
);
vi.mock('@/lib/server/ip-hash', async () =>
  (await import('@/features/ask/testing/ask-route')).ipHashModule(),
);
vi.mock('@/lib/log/log', async () =>
  (await import('@/features/ask/testing/ask-route')).logModule({ error: logError }),
);

function ask(): NextRequest {
  return askRequest({ question: SECRET_QUESTION });
}

describe('/api/ask error logging', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    logError.mockClear();
  });

  it('logs a gateway failure as name, statusCode and message only, never the request body', async () => {
    const { POST } = await import('@/app/api/ask/route');
    await drain(await POST(ask()));

    const upstream = logError.mock.calls.find(([msg]) => msg === 'ask upstream error');
    expect(upstream, 'the upstream failure must still be logged').toBeDefined();
    expect(
      JSON.stringify(logError.mock.calls),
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

    expect(logError.mock.calls.some(([msg]) => msg === 'ask stream failed')).toBe(true);
    expect(JSON.stringify(logError.mock.calls)).not.toContain('canary-7f3a91');
  });
});
