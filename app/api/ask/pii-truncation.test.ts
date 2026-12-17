import type { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest } from '@/features/ask/testing/ask-route';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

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
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

let logs: LogSpy;

const ANSWER_LOG_CHARS = 1000;
const FILLER = 'q';

const STRADDLING_PII = [
  ['an email', 'jane.doe@example.com', 'jane'],
  ['a phone number', '11 99999-9999', '99999'],
] as const;

function request(question: string): NextRequest {
  return askRequest({ question });
}

function answering(answer: string): void {
  upstream.current = streamingModel([
    ...textChunks(answer),
    finishWith('stop', 'stop', { inputTokens: 2000, outputTokens: 40 }),
  ]);
}

async function storedRecord(question: string): Promise<{ question: string; answer: string }> {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(request(question));
  await res.text();
  const day = new Date().toISOString().slice(0, 10);
  let record: { question: string; answer: string } | undefined;
  await vi.waitFor(async () => {
    record = (await redis.get(`ask:log:${day}:${res.headers.get('X-Request-Id') ?? ''}`)) as
      | { question: string; answer: string }
      | undefined;
    expect(record).toBeTruthy();
  });
  return record as { question: string; answer: string };
}

describe('/api/ask log redaction at the truncation boundary', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
    answering('Erik builds web applications.');
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it.each(STRADDLING_PII)(
    'does not store the head of %s that straddles the question cut',
    async (_label, pii, head) => {
      const padding = FILLER.repeat(ASK_MAX_QUESTION_CHARS - 10);
      const question = `${padding} ${pii} and more text after it`;
      expect(question.indexOf(pii)).toBeLessThan(ASK_MAX_QUESTION_CHARS);
      expect(question.indexOf(pii) + pii.length).toBeGreaterThan(ASK_MAX_QUESTION_CHARS);

      const record = await storedRecord(question);

      expect(
        record.question,
        'redaction ran after the 500 character cut, so a cut identifier no longer matched its pattern and persisted',
      ).not.toContain(head);
    },
  );

  it.each(STRADDLING_PII)(
    'does not store the head of %s that straddles the answer cut',
    async (_label, pii, head) => {
      const padding = FILLER.repeat(ANSWER_LOG_CHARS - 11);
      const answer = `${padding} ${pii} and more text after it`;
      expect(answer.indexOf(pii)).toBeLessThan(ANSWER_LOG_CHARS);
      expect(answer.indexOf(pii) + pii.length).toBeGreaterThan(ANSWER_LOG_CHARS);
      answering(answer);

      const record = await storedRecord('Who is Erik?');

      expect(record.answer).not.toContain(head);
    },
  );

  it('still sends the model the question cut to the length limit', async () => {
    const { POST } = await import('@/app/api/ask/route');
    await (await POST(request(FILLER.repeat(ASK_MAX_QUESTION_CHARS + 200)))).text();

    const prompt = upstream.current.doStreamCalls[0]?.prompt ?? [];
    const userTurn = prompt
      .filter((message) => message.role === 'user')
      .flatMap((message) => message.content)
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('');
    expect(userTurn).toContain(FILLER.repeat(ASK_MAX_QUESTION_CHARS));
    expect(userTurn).not.toContain(FILLER.repeat(ASK_MAX_QUESTION_CHARS + 1));
  });
});
