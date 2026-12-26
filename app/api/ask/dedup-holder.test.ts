import { createHash } from 'node:crypto';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failsBeforeFirstChunk } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const IP = 'hashed-ip';
const QUESTION = 'Who is Erik?';
const OTHER_HOLDER = 'another-request';
const EXHAUSTED_SPEND = 1_000_000_000_000;

const digest = createHash('sha256').update(QUESTION).digest('hex').slice(0, 16);
const monthKey = () => `ask:spend:${new Date().toISOString().slice(0, 7)}`;

let logs: LogSpy;
let upstream: MockLanguageModelV4;

async function otherRequestsLock(): Promise<string> {
  const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
  const key = `ask:dedup:${await clientRateLimitKey({ headers: new Headers() })}:${digest}`;
  await redis.set(key, OTHER_HOLDER, { ex: 60 });
  redis.failCommand('set', new Error('store unavailable'));
  return key;
}

async function ask(): Promise<Response> {
  const { POST } = await import('@/app/api/ask/route');
  return POST(askRequest({ question: QUESTION }));
}

describe('/api/ask a request admitted without the lock leaves it alone', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => upstream });
    redis.recover();
    await redis.flushall();
    upstream = failsBeforeFirstChunk(new Error('gateway down'));
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    redis.recover();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('when its answer fails before the first word', async () => {
    const key = await otherRequestsLock();

    const res = await ask();
    await readBody(res);
    await vi.waitFor(() =>
      expect(logs.info).toHaveBeenCalledWith('ask completed', expect.anything()),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(await redis.get(key)).toBe(OTHER_HOLDER);
  });

  it('when the budget refuses it', async () => {
    const key = await otherRequestsLock();
    await redis.incrby(monthKey(), EXHAUSTED_SPEND);

    const res = await ask();

    expect(res.status).toBe(503);
    expect(await redis.get(key)).toBe(OTHER_HOLDER);
  });
});

describe('the lock is released only by the request that holds it', () => {
  beforeEach(async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps a lock that a later request took over after the first one expired', async () => {
    const { checkIdenticalQuestion, releaseIdenticalQuestion } = await import(
      '@/features/ask/server/dedup'
    );
    const first = await checkIdenticalQuestion(IP, QUESTION, 'first');
    await redis.del(`ask:dedup:${IP}:${digest}`);
    await checkIdenticalQuestion(IP, QUESTION, 'second');
    redis.clearCalls();

    await releaseIdenticalQuestion(IP, QUESTION, 'first');

    expect(first).toEqual({ allowed: true, held: true });
    expect(redis.calls.map((call) => call.command)).toEqual(['eval']);
    expect(await redis.get(`ask:dedup:${IP}:${digest}`)).toBe('second');

    await releaseIdenticalQuestion(IP, QUESTION, 'second');
    expect(await redis.exists(`ask:dedup:${IP}:${digest}`)).toBe(0);
  });
});

describe('/api/ask a lock that outlived its time belongs to the next request', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function ownLockKey(): Promise<string> {
    const { clientRateLimitKey } = await import('@/lib/server/rate-limit-key');
    return `ask:dedup:${await clientRateLimitKey({ headers: new Headers() })}:${digest}`;
  }

  it('when the slow answer fails and is settled', async () => {
    const key = await ownLockKey();
    const slow = new MockLanguageModelV4({
      doStream: async () => {
        await redis.set(key, OTHER_HOLDER, { ex: 60 });
        throw new Error('gateway down');
      },
    });
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => slow });

    const res = await ask();
    await readBody(res);
    await vi.waitFor(() =>
      expect(logs.info).toHaveBeenCalledWith('ask completed', expect.anything()),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(await redis.get(key)).toBe(OTHER_HOLDER);
  });

  it('when the slow model call never starts and the reservation is abandoned', async () => {
    const key = await ownLockKey();
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', {
      languageModel: () => {
        void redis.set(key, OTHER_HOLDER, { ex: 60 });
        throw new Error('no such model');
      },
    });

    const res = await ask();

    expect(res.status).toBe(500);
    expect(await redis.get(key)).toBe(OTHER_HOLDER);
  });
});
