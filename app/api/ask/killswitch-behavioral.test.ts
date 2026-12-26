import type { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import type { FakeRedis } from '@/tests/support/fake-redis';

const rateLimitMock = vi.fn(async () => ({ success: true }));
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
      limit = rateLimitMock;
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

function makeRequest(question = 'Who is Erik?'): NextRequest {
  return askRequest({ question });
}

let redis: FakeRedis;
let logs: { warn: MockInstance };

beforeEach(async () => {
  vi.resetModules();
  rateLimitMock.mockReset().mockResolvedValue({ success: true });
  const { log } = await import('@/lib/log/log');
  vi.spyOn(log, 'info').mockImplementation(() => undefined);
  vi.spyOn(log, 'error').mockImplementation(() => undefined);
  logs = { warn: vi.spyOn(log, 'warn').mockImplementation(() => undefined) };
  redis = (await import('@/lib/redis/redis')).getRedis() as unknown as FakeRedis;
  redis.recover();
  await redis.flushall();
  upstream.current = streamingModel([...textChunks('ok'), finishWith('stop')]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const monthKey = () => `ask:spend:${new Date().toISOString().slice(0, 7)}`;

async function expectNothingSpent(res: Response): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  expect(await redis.exists(monthKey())).toBe(0);
  expect(upstream.current.doStreamCalls).toHaveLength(0);
  expect(await redis.exists(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`)).toBe(0);
}

const OFF_KEYWORDS = ['false', '0', 'off', 'no', 'disabled'];

describe('/api/ask kill switch: behavioral (PR 7, replaces source-grep)', () => {
  for (const keyword of OFF_KEYWORDS) {
    it(`rejects with 503 + email-fallback message when ASK_ENABLED='${keyword}'`, async () => {
      vi.stubEnv('ASK_ENABLED', keyword);
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      const body = (await res.json()) as { error: string };
      expect(body.error.toLowerCase()).toContain('email erikhenriquealvescunha@gmail.com');
      expect(rateLimitMock).not.toHaveBeenCalled();
      await expectNothingSpent(res);
    });
  }

  for (const keyword of OFF_KEYWORDS) {
    it(`also rejects when ASK_ENABLED='${keyword.toUpperCase()}' (case-insensitive)`, async () => {
      vi.stubEnv('ASK_ENABLED', keyword.toUpperCase());
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(rateLimitMock).not.toHaveBeenCalled();
    });
  }

  for (const keyword of OFF_KEYWORDS) {
    it(`also rejects when ASK_ENABLED=' ${keyword} ' (trimmed)`, async () => {
      vi.stubEnv('ASK_ENABLED', `  ${keyword}  `);
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(rateLimitMock).not.toHaveBeenCalled();
    });
  }

  it("passes the request through when ASK_ENABLED='true'", async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(rateLimitMock).toHaveBeenCalledTimes(2);

    const reader = res.body?.getReader();
    if (reader) {
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    }
    expect(await redis.exists(monthKey())).toBe(1);
    expect(upstream.current.doStreamCalls).toHaveLength(1);
  });

  it('also passes when ASK_ENABLED is unset (treated as on)', async () => {
    vi.stubEnv('ASK_ENABLED', '');
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);

    const reader = res.body?.getReader();
    if (reader) {
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    }
  });

  it('rejects with 503 and one warning on a value that is neither on nor off', async () => {
    for (const value of ['maybe', 'flase', 'yes', 'enabled']) {
      vi.stubEnv('ASK_ENABLED', value);
      logs.warn.mockClear();
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(makeRequest());
      expect(res.status).toBe(503);
      expect(logs.warn).toHaveBeenCalledTimes(1);
      expect(rateLimitMock).not.toHaveBeenCalled();
      await expectNothingSpent(res);
    }
  });
});

describe('/api/ask cold start', () => {
  it.each([
    ['false', 'false'],
    [undefined, 'unset'],
  ])('records the kill switch value %s as %s when the route loads', async (value, recorded) => {
    vi.stubEnv('ASK_ENABLED', value);
    const { log } = await import('@/lib/log/log');
    await import('@/app/api/ask/route');
    expect(log.info).toHaveBeenCalledWith(expect.any(String), { askEnabled: recorded });
  });

  it('still loads and answers when the logger throws on the cold start line', async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    const { log } = await import('@/lib/log/log');
    vi.mocked(log.info).mockImplementationOnce(() => {
      throw new Error('log sink closed');
    });
    const fallback = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    expect(fallback).toHaveBeenCalled();
    await res.text();
  });
});
