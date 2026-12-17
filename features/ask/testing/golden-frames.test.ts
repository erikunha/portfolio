import type { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  failsBeforeFirstChunk,
  finishWith,
  type StreamPart,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';
import {
  encodeParsedFrame,
  GOLDEN_FRAMES,
  GOLDEN_REQUEST_ID,
  type GoldenFrameKind,
  withoutTrimmedWhitespace,
} from '@/features/ask/testing/golden-frames';
import { parseStreamChunk, REQUEST_ID_HEADER } from '@/lib/http/stream-protocol';

const held = { model: undefined as unknown };

Object.assign(globalThis, {
  AI_SDK_DEFAULT_PROVIDER: { languageModel: () => held.model },
});

const CLOCK_STEP_MS = 1000;
const MAX_CLOCK_STEPS = 30;
const LEAK_TEXT = '## Identity';

type Drive = {
  model: MockLanguageModelV4;
  stall?: boolean;
};

const DRIVES: Record<GoldenFrameKind, Drive> = {
  text: {
    model: streamingModel([...textChunks('Erik builds ', 'fast sites. '), finishWith('stop')]),
  },
  reference: {
    model: streamingModel([...textChunks('Erik is based in Brazil. '), finishWith('stop')]),
  },
  truncated: {
    model: streamingModel([
      ...textChunks('Erik has shipped many ', 'projects '),
      finishWith('length'),
    ]),
  },
  refused: {
    model: streamingModel([...textChunks('I cannot '), finishWith('content-filter', 'refusal')]),
  },
  guardAbort: { model: streamingModel([...textChunks('Sure. ', LEAK_TEXT), finishWith('stop')]) },
  upstreamFailure: { model: failsBeforeFirstChunk(new Error('gateway refused')) },
  stall: { model: stallsAfter(textChunks('Erik is ')), stall: true },
  errorSentinel: {
    model: streamingModel([
      ...textChunks('Erik works '),
      { type: 'error', error: new Error('upstream broke') } as StreamPart,
      finishWith('error'),
    ]),
  },
};

async function encodeThroughRealStream(kind: GoldenFrameKind): Promise<string[]> {
  const drive = DRIVES[kind];
  held.model = drive.model;
  if (drive.stall) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { createAskStream } = await import('@/features/ask/server/stream');
  const stream = createAskStream({
    requestId: GOLDEN_REQUEST_ID,
    ipHash: 'hash',
    startedAt: Date.now(),
    question: 'q',
    fullQuestion: 'q',
    answerLocale: 'en',
    reserved: 1,
    budgetKey: 'b',
    dailyKey: 'd',
  });
  const reader = stream.readable.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  const pump = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(decoder.decode(value, { stream: true }));
    }
  })();
  const finished = Promise.all([pump, stream.settle()]);
  if (drive.stall) {
    let settled = false;
    void finished.then(() => {
      settled = true;
    });
    for (let step = 0; step < MAX_CLOCK_STEPS && !settled; step += 1) {
      await vi.advanceTimersByTimeAsync(CLOCK_STEP_MS);
    }
  }
  await finished;
  return chunks;
}

describe('golden ask wire frames', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const kinds = Object.keys(DRIVES) as GoldenFrameKind[];

  it('covers every frame kind the ask stream can end with', () => {
    expect(kinds.sort()).toEqual(Object.keys(DRIVES).sort());
  });

  describe.each(kinds)('%s', (kind) => {
    const frame = GOLDEN_FRAMES[kind] ?? {
      chunks: [] as string[],
      body: '',
      parsed: null,
      headers: {},
    };

    it('equals the bytes the real ask stream writes', async () => {
      expect(await encodeThroughRealStream(kind)).toEqual(frame.chunks);
    });

    it('is the concatenation of its chunks', () => {
      expect(frame.chunks.join('')).toBe(frame.body);
    });

    it('decodes with parseStreamChunk to the recorded result', () => {
      expect(parseStreamChunk(frame.body)).toEqual(frame.parsed);
    });

    it('re-encodes from its decoded result to the same body, less the whitespace the decoder trims', () => {
      const reencoded = encodeParsedFrame(parseStreamChunk(frame.body));
      expect(reencoded).toBe(withoutTrimmedWhitespace(frame.body));
      expect(parseStreamChunk(reencoded)).toEqual(frame.parsed);
    });
  });

  it('carries the request id header only on the reference frame', () => {
    expect(GOLDEN_FRAMES.reference.headers).toEqual({ [REQUEST_ID_HEADER]: GOLDEN_REQUEST_ID });
    expect(GOLDEN_FRAMES.text.headers).toEqual({});
  });
});
