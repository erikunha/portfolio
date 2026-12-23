import { streamText } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  failsBeforeFirstChunk,
  finishWith,
  stallsAfter,
  streamingModel,
  textChunks,
} from '@/features/ask/testing/ask-model';

const CHUNK_TIMEOUT_MS = 50;

async function drain(result: ReturnType<typeof streamText>): Promise<string> {
  let text = '';
  for await (const chunk of result.textStream) text += chunk;
  return text;
}

describe('the ask model builders, through the real streamText', () => {
  it('streams the text chunks in order and finishes with the given reason', async () => {
    const result = streamText({
      model: streamingModel([...textChunks('Erik ', 'builds'), finishWith('stop')]),
      prompt: 'x',
    });

    expect(await drain(result)).toBe('Erik builds');
    expect(await result.finishReason).toBe('stop');
  });

  it('builds its chunks on each call when given a function', async () => {
    let answer = 'first';
    const model = streamingModel(() => [...textChunks(answer), finishWith('stop')]);
    expect(await drain(streamText({ model, prompt: 'x' }))).toBe('first');
    answer = 'second';
    expect(await drain(streamText({ model, prompt: 'x' }))).toBe('second');
  });

  it('reports a refusal as a content-filter finish with no text', async () => {
    const result = streamText({
      model: streamingModel([finishWith('content-filter', 'refusal')]),
      prompt: 'x',
    });

    expect(await drain(result)).toBe('');
    expect(await result.finishReason).toBe('content-filter');
  });

  it('fails before the first chunk with the given error', async () => {
    const errors: unknown[] = [];
    const result = streamText({
      model: failsBeforeFirstChunk(new Error('gateway refused')),
      prompt: 'x',
      onError: ({ error }) => errors.push(error),
    });

    expect(await drain(result)).toBe('');
    expect(errors).toEqual([expect.objectContaining({ message: 'gateway refused' })]);
  });

  it('stalls after its chunks until the caller aborts', async () => {
    const result = streamText({
      model: stallsAfter(textChunks('partial')),
      prompt: 'x',
      timeout: { chunkMs: CHUNK_TIMEOUT_MS },
    });

    expect(await drain(result)).toBe('partial');
    await expect(result.finishReason).rejects.toThrow(/timeout/i);
  });
});
