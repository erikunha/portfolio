import type { MockLanguageModelV4 } from 'ai/test';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { MAX_ANSWER_CHARS } from '@/features/ask/server/output-guard';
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

function modelStream(deltas: string[], finishReason: 'length' | 'stop') {
  return streamingModel([...textChunks(...deltas), finishWith(finishReason)]);
}

function request(locale: 'en' | 'pt'): NextRequest {
  return askRequest(
    { question: 'Give me everything about Erik', locale },
    { headers: { 'x-site-locale': locale } },
  );
}

async function answerBody(
  deltas: string[],
  finishReason: 'length' | 'stop',
  locale: 'en' | 'pt' = 'en',
) {
  upstream.current = modelStream(deltas, finishReason);
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(request(locale));
  expect(res.status).toBe(200);
  return readBody(res);
}

describe('/api/ask: a capped answer ends on a whole word before the notice', () => {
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

  it.each(['en', 'pt'] as const)(
    'drops the partial word the output-token cap cut, then appends the %s notice',
    async (locale) => {
      const notice = askErrors[locale].truncation;
      const body = await answerBody(['Erik shipped a governed L'], 'length', locale);

      expect(body.endsWith(notice)).toBe(true);
      expect(body.slice(0, -notice.length).trimEnd()).toBe('Erik shipped a governed');
    },
  );

  it('drops the partial word when the cut falls across token-sized deltas', async () => {
    const notice = askErrors.en.truncation;
    const body = await answerBody(['Erik shipped a gover', 'ned LL', 'M gate'], 'length');

    expect(body.slice(0, -notice.length).trimEnd()).toBe('Erik shipped a governed LLM');
  });

  it('keeps the whole answer, final word included, on a normal finish', async () => {
    const body = await answerBody(['Erik works at ', 'Ray', 'lu'], 'stop');

    expect(body).toBe('Erik works at Raylu');
  });

  it('ends a guard-length abort on a whole word and keeps the cap a hard bound', async () => {
    const { parseStreamChunk } = await import('@/lib/http/stream-protocol');
    const wholeWords = 'word '.repeat(Math.floor((MAX_ANSWER_CHARS - 50) / 5));
    const body = await answerBody([`${wholeWords}parti`, `al ${'x'.repeat(100)}`], 'stop');

    const parsed = parseStreamChunk(body);
    expect(parsed.ok).toBe(false);
    expect(parsed.displayText.endsWith('word')).toBe(true);
    expect(parsed.displayText.length).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
  });

  it('never emits more than the model produced when nothing was cut', async () => {
    const { parseStreamChunk } = await import('@/lib/http/stream-protocol');
    const body = await answerBody(['one two ', 'three'], 'stop');

    expect(parseStreamChunk(body)).toEqual({ ok: true, displayText: 'one two three' });
  });
});
