import type { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const upstream = vi.hoisted(() => ({ current: undefined as unknown as MockLanguageModelV4 }));

vi.mock('@/features/ask/server/model', async () => {
  const { MockLanguageModelV4 } = await import('ai/test');
  return {
    ASK_MODEL: new MockLanguageModelV4({
      doStream: async (options) => upstream.current.doStream(options),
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

let finishOverride: (() => Promise<unknown>) | undefined;

vi.mock('ai', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('ai')>();
  return {
    ...sdk,
    streamText(...args: Parameters<typeof sdk.streamText>) {
      const result = sdk.streamText(...args);
      if (finishOverride) Object.defineProperty(result, 'finishReason', { get: finishOverride });
      return result;
    },
  };
});

function answer(text: string, reason: 'length' | 'stop' = 'stop') {
  upstream.current = streamingModel([...textChunks(text), finishWith(reason)]);
}

function makeRequest(question: string): NextRequest {
  return askRequest({ question });
}

describe('/api/ask behavioral: finishReason length handling', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    finishOverride = undefined;
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('drops the cut word and appends an explicit truncation notice when the model hits the output-token cap', async () => {
    answer('The last receipt is ONBO', 'length');

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('List every performance receipt'));
    expect(res.status).toBe(200);

    const body = await readBody(res);
    expect(body).toContain('The last receipt is');
    expect(body).not.toContain('ONBO');
    expect(body).toMatch(/\[answer truncated/i);
    expect(
      body.endsWith('.') || /\]\s*$/.test(body),
      `the stream must close with the notice, not mid-word (got: ${JSON.stringify(body.slice(-40))})`,
    ).toBe(true);
  });

  it('does not append the truncation notice on a normal finish', async () => {
    answer('Erik works at Raylu, remote, since Jun 2026.');

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Where does Erik work?'));
    expect(res.status).toBe(200);

    const body = await readBody(res);
    expect(body).toBe('Erik works at Raylu, remote, since Jun 2026.');
    expect(body).not.toMatch(/\[answer truncated/i);
  });

  it('still streams cleanly when finishReason never resolves a known value', async () => {
    answer('plain answer');
    finishOverride = () => Promise.resolve('unknown');

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Anything'));
    expect(res.status).toBe(200);

    const body = await readBody(res);
    expect(body).toBe('plain answer');
  });

  it('closes the stream within the usage deadline when finishReason never settles', async () => {
    answer('hung finish reason');
    const deadline = Promise.withResolvers<void>();
    finishOverride = () => {
      vi.useFakeTimers();
      deadline.resolve();
      return new Promise(() => undefined);
    };

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Anything'));
    try {
      let settled = false;
      const pending = readBody(res).then((body) => {
        settled = true;
        return body;
      });
      await deadline.promise;
      await vi.advanceTimersByTimeAsync(999);
      expect(settled, 'the stream waits for the full usage deadline').toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toBe('hung finish reason');
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('streams cleanly when finishReason rejects', async () => {
    answer('rejected finish reason');
    finishOverride = () => Promise.reject(new Error('boom'));

    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest('Anything'));

    expect(await readBody(res)).toBe('rejected finish reason');
  });

  it('records the finish reason in the completion log', async () => {
    answer('cut', 'length');

    const { POST } = await import('@/app/api/ask/route');
    await readBody(await POST(makeRequest('List every receipt')));

    await vi.waitFor(() => {
      expect(logs.info).toHaveBeenCalledWith(
        'ask completed',
        expect.objectContaining({ truncated: true }),
      );
    });
  });
});
