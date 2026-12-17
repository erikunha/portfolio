import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';

type StreamResult = Awaited<ReturnType<MockLanguageModelV4['doStream']>>;
export type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never;
type FinishReason =
  | 'stop'
  | 'length'
  | 'content-filter'
  | 'tool-calls'
  | 'error'
  | 'other'
  | 'interrupted';

const TEXT_ID = 't';
const INPUT_TOKENS = 10;

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export function finishWith(
  unified: FinishReason,
  raw: string = unified,
  usage: Usage = { inputTokens: INPUT_TOKENS, outputTokens: 0 },
): StreamPart {
  return {
    type: 'finish',
    finishReason: { unified, raw },
    usage: {
      inputTokens: {
        total: usage.inputTokens,
        noCache: usage.inputTokens,
        cacheRead: 0,
        cacheWrite: 0,
      },
      outputTokens: { total: usage.outputTokens, text: usage.outputTokens, reasoning: 0 },
    },
  } as StreamPart;
}

export function textChunks(...deltas: string[]): StreamPart[] {
  return [
    { type: 'text-start', id: TEXT_ID },
    ...deltas.map((delta) => ({ type: 'text-delta', id: TEXT_ID, delta })),
    { type: 'text-end', id: TEXT_ID },
  ] as StreamPart[];
}

export type ChunkSource = readonly StreamPart[] | (() => readonly StreamPart[]);

export function streamingModel(source: ChunkSource): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => {
      const chunks = typeof source === 'function' ? source() : source;
      return { stream: simulateReadableStream({ chunks: [...chunks] }) };
    },
  });
}

export function failsBeforeFirstChunk(error: Error): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

export function stallsAfter(chunks: readonly StreamPart[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason));
        },
      }),
    }),
  });
}
