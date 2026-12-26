import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const LOCK_KEY = /^ask:dedup:([0-9a-f]{16}):/;
const ACCEPTED = 'Who is Erik?';

let logs: LogSpy;

async function ask(body: unknown): Promise<string> {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest(body));
  await readBody(res);
  return res.headers.get('X-Request-Id') ?? '';
}

function addressCode(): string {
  const codes = redis
    .callsOf('set')
    .map(({ args }) => LOCK_KEY.exec(String(args[0]))?.[1])
    .filter((code) => code !== undefined);
  return codes[0] ?? '';
}

describe('the ask log and the address code', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', {
      specificationVersion: 'v4',
      languageModel: () =>
        streamingModel([...textChunks('An answer.'), finishWith('stop', 'stop')]),
    });
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('names the request number of a stored question in no log line with the address code', async () => {
    const requestId = await ask({ question: ACCEPTED });

    expect(logs.info).toHaveBeenCalledWith('ask request received', {
      requestId,
      promptVersion: expect.any(String),
    });
    expect(addressCode()).not.toBe('');
    const lines = [logs.info, logs.warn, logs.error].flatMap((spy) => spy.mock.calls);
    expect(JSON.stringify(lines)).not.toContain(addressCode());
  });
});
