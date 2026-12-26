import { customProvider } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_MODEL } from '@/features/ask/server/model';
import { createAskStream } from '@/features/ask/server/stream';
import { finishWith, type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const FIRST_TEXT_AFTER_MS = 400;
const FINISH_AFTER_TEXT_MS = 600;
const SETTLE_AFTER_STREAM_MS = 50;
const TOTAL_MS = FIRST_TEXT_AFTER_MS + FINISH_AFTER_TEXT_MS;

type SdkGlobal = typeof globalThis & { AI_SDK_DEFAULT_PROVIDER?: unknown };

let logs: LogSpy;
let upstream: ReadableStreamDefaultController<StreamPart>;

function startAsk() {
  const parts = new ReadableStream<StreamPart>({
    start(controller) {
      upstream = controller;
    },
  });
  (globalThis as SdkGlobal).AI_SDK_DEFAULT_PROVIDER = customProvider({
    languageModels: {
      [ASK_MODEL]: new MockLanguageModelV4({ doStream: async () => ({ stream: parts }) }),
    },
  });
  const stream = createAskStream({
    requestId: 'timing-request',
    ipHash: 'timing-caller',
    startedAt: Date.now(),
    question: 'What is your stack?',
    fullQuestion: 'What is your stack?',
    answerLocale: 'en',
    reserved: 0,
    budgetKey: 'ask:tokens:test',
    dailyKey: 'ask:tokens:test:day',
  });
  return { reader: stream.readable.getReader(), settle: stream.settle };
}

function send(...parts: StreamPart[]): void {
  for (const part of parts) upstream.enqueue(part);
}

async function finishAndSettle(
  { reader, settle }: ReturnType<typeof startAsk>,
  ...parts: StreamPart[]
): Promise<Record<string, unknown> | undefined> {
  send(...parts);
  upstream.close();
  while (!(await reader.read()).done);
  vi.advanceTimersByTime(SETTLE_AFTER_STREAM_MS);
  await settle();
  const completed = logs.info.mock.calls.find((call) => call[0] === 'ask completed');
  return completed?.[1] as Record<string, unknown> | undefined;
}

describe('the ask completed line says how long the answer took and how it ended', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
    logs = spyOnLog();
  });

  afterEach(() => {
    delete (globalThis as SdkGlobal).AI_SDK_DEFAULT_PROVIDER;
    logs.restore();
    vi.useRealTimers();
  });

  it('times the first text and the end of the stream, without the settlement that follows', async () => {
    const ask = startAsk();
    const [textStart, textDelta, textEnd] = textChunks('Angular and React. ');

    vi.advanceTimersByTime(FIRST_TEXT_AFTER_MS);
    send(textStart as StreamPart, textDelta as StreamPart);
    await ask.reader.read();
    vi.advanceTimersByTime(FINISH_AFTER_TEXT_MS);
    const line = await finishAndSettle(ask, textEnd as StreamPart, finishWith('length'));

    expect(line).toMatchObject({
      ttftMs: FIRST_TEXT_AFTER_MS,
      durationMs: TOTAL_MS,
      finishReason: 'length',
      status: 'completed',
    });
  });

  it('reports a null ttftMs when the model finishes without any text', async () => {
    const ask = startAsk();

    vi.advanceTimersByTime(FIRST_TEXT_AFTER_MS + FINISH_AFTER_TEXT_MS);
    const line = await finishAndSettle(ask, finishWith('content-filter'));

    expect(line).toMatchObject({
      ttftMs: null,
      durationMs: TOTAL_MS,
      finishReason: 'content-filter',
      status: 'refused',
    });
  });

  it('keeps the timings and reports no finish reason when the provider fails', async () => {
    const ask = startAsk();

    vi.advanceTimersByTime(FIRST_TEXT_AFTER_MS + FINISH_AFTER_TEXT_MS);
    const line = await finishAndSettle(ask, { type: 'error', error: new Error('overloaded') });

    expect(line).toMatchObject({
      ttftMs: null,
      durationMs: TOTAL_MS,
      finishReason: null,
      status: 'errored',
    });
  });
});
