import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const upstream = vi.hoisted(() => ({
  partialAnswer: 'Erik works at Raylu, remote, and the last receipt is ONBO',
  finishReason: 'interrupted' as 'interrupted' | 'stop',
}));

vi.mock('@/features/ask/server/model', async () => {
  const { finishWith, streamingModel, textChunks } = await import(
    '@/features/ask/testing/ask-model'
  );
  return {
    ASK_MODEL: streamingModel(() => [
      ...textChunks(upstream.partialAnswer),
      finishWith(upstream.finishReason, upstream.finishReason, {
        inputTokens: 10,
        outputTokens: 8,
      }),
    ]),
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

async function persistedStatus(res: Response): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  let record: { status: string } | undefined;
  await vi.waitFor(async () => {
    record = (await redis.get(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`)) as
      | { status: string }
      | undefined;
    expect(record).toBeTruthy();
  });
  return (record as { status: string }).status;
}

describe('/api/ask when the provider reports the stream as interrupted', () => {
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

  it('tells the visitor the answer was interrupted and records the run as errored', async () => {
    upstream.finishReason = 'interrupted';
    const { POST } = await import('@/app/api/ask/route');
    const { STREAM_ERR_SENTINEL } = await import('@/lib/http/stream-protocol');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    const body = await readBody(res);

    expect(body).toBe(
      `${upstream.partialAnswer}${STREAM_ERR_SENTINEL}${askErrors[SITE_LOCALE.en].interrupted}`,
    );
    expect(
      await persistedStatus(res),
      'a stream cut mid-answer is not a completed interaction',
    ).toBe('errored');
  });

  it('leaves a stream that finished with a stop reason completed', async () => {
    upstream.finishReason = 'stop';
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(askRequest({ question: 'Who is Erik?' }));
    const body = await readBody(res);

    expect(body).toBe(upstream.partialAnswer);
    expect(await persistedStatus(res)).toBe('completed');
  });
});
