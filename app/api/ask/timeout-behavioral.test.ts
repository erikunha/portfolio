import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';

const mockStreamText = vi.fn();

vi.mock('ai', () => ({
  streamText: mockStreamText,
}));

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
  (await import('@/features/ask/testing/ask-route')).logModule(),
);

function makeFailingResult(message: string) {
  const err = new Error(message);
  return {
    textStream: {
      [Symbol.asyncIterator]() {
        return {
          next() {
            return Promise.reject(err);
          },
        };
      },
    },
    usage: Promise.resolve({ inputTokens: 0, outputTokens: 0 }),
  };
}

function makeStalledResult() {
  return {
    textStream: {
      [Symbol.asyncIterator]() {
        let step = 0;
        return {
          next() {
            step += 1;
            if (step === 1) {
              return Promise.resolve({ done: false, value: 'partial answer' });
            }
            return new Promise<never>(() => undefined);
          },
        };
      },
    },
    usage: Promise.resolve({ inputTokens: 0, outputTokens: 0 }),
  };
}

function makeOkResult(text = 'hello') {
  return {
    textStream: {
      async *[Symbol.asyncIterator]() {
        yield text;
      },
    },
    usage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }),
  };
}

function makeRequest(question: string): NextRequest {
  return askRequest({ question });
}

describe('/api/ask behavioral: stream-initiation failure handling', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.resetModules();
    mockStreamText.mockReset();
  });

  it('returns HTTP 200 with the generic upstream error when the stream fails to start', async () => {
    mockStreamText.mockReturnValueOnce(makeFailingResult('Request timed out after 30000ms'));

    const { POST } = await import('@/app/api/ask/route');

    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);

    const body = await readBody(res);
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');
    const { askErrors } = await import('@/content/ask-errors');
    expect(body.startsWith(STREAM_ERR_SENTINEL)).toBe(true);
    expect(body, 'a raw upstream message must never reach the visitor').not.toContain('timed out');
    expect(body).toBe(`${STREAM_ERR_SENTINEL}${askErrors.en.interrupted}`);
  });

  it.each([
    ['en', askErrors.en.interrupted],
    ['pt', askErrors.pt.interrupted],
  ] as const)(
    'words a failed stream in the visitor language (%s) and keeps the cause in the server log',
    async (locale, interrupted) => {
      const cause = 'Gateway request failed: 402 at https://ai-gateway.example/v1';
      mockStreamText.mockReturnValueOnce(makeFailingResult(cause));

      const { POST } = await import('@/app/api/ask/route');
      const { log } = await import('@/lib/log/log');
      const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');

      const res = await POST(
        askRequest({ question: 'Who is Erik?', locale }, { headers: { 'x-site-locale': locale } }),
      );
      const body = await readBody(res);

      expect(body, 'the stream error line is the localized copy, not the exception text').toBe(
        `${STREAM_ERR_SENTINEL}${interrupted}`,
      );
      expect(body).not.toContain('ai-gateway');
      expect(vi.mocked(log.error)).toHaveBeenCalledWith(
        'ask stream failed',
        expect.objectContaining({ error: expect.objectContaining({ message: cause }) }),
      );
    },
  );
});

describe('/api/ask behavioral: mid-stream timeout watchdog', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.resetModules();
    mockStreamText.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits STREAM_ERR_SENTINEL and closes when the stream stalls mid-flight', async () => {
    mockStreamText.mockReturnValueOnce(makeStalledResult());

    vi.useFakeTimers();
    const { POST } = await import('@/app/api/ask/route');
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');

    const res = await POST(makeRequest('Who is Erik?'));
    expect(res.status).toBe(200);

    const reader = res.body?.getReader();
    expect(reader).toBeDefined();
    const dec = new TextDecoder();
    let out = '';
    const pump = (async () => {
      if (!reader) return;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) out += dec.decode(value, { stream: true });
      }
    })();

    await vi.advanceTimersByTimeAsync(20_000);
    await pump;

    expect(out).toContain('partial answer');
    expect(out).toContain(STREAM_ERR_SENTINEL);
    expect(out, 'the watchdog reason is internal and must not reach the visitor').not.toContain(
      'mid-stream timeout',
    );
    expect(out).toContain(askErrors.en.interrupted);
  });
});

describe('/api/ask behavioral: X-Request-Id response header', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.resetModules();
    mockStreamText.mockReset();
  });

  it('returns X-Request-Id on the streaming success path', async () => {
    mockStreamText.mockReturnValueOnce(makeOkResult());

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);
    const requestId = res.headers.get('x-request-id');
    expect(requestId).not.toBeNull();
    expect(requestId).toMatch(UUID_V4);

    await readBody(res);
  });

  it('returns X-Request-Id even when the stream fails to start', async () => {
    mockStreamText.mockReturnValueOnce(makeFailingResult('upstream 503'));

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Who is Erik?'));

    expect(res.status).toBe(200);
    const requestId = res.headers.get('x-request-id');
    expect(requestId).not.toBeNull();
    expect(requestId).toMatch(UUID_V4);

    await readBody(res);
  });
});
