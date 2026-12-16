import { describe, expect, it } from 'vitest';
import { parseStreamChunk, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';

const ANSWER = 'ação 🎸';
const ERROR_MESSAGE = 'erro';
const NUL = '\x00';
const REPLACEMENT = '�';
const encoder = new TextEncoder();

type Frame = ReturnType<typeof parseStreamChunk>;

function partitions(bytes: Uint8Array, cuts: readonly number[]): Uint8Array[] {
  const edges = [0, ...cuts, bytes.length];
  return edges.slice(1).map((end, index) => bytes.slice(edges[index], end));
}

function replay(chunks: readonly Uint8Array[]): Frame[] {
  const decoder = new TextDecoder();
  const frames: Frame[] = [];
  let accumulated = '';
  for (const chunk of chunks) {
    accumulated += decoder.decode(chunk, { stream: true });
    frames.push(parseStreamChunk(accumulated));
  }
  accumulated += decoder.decode();
  frames.push(parseStreamChunk(accumulated));
  return frames;
}

function everySingleCut(bytes: Uint8Array): number[][] {
  return Array.from({ length: bytes.length - 1 }, (_, index) => [index + 1]);
}

function everyDoubleCut(bytes: Uint8Array): number[][] {
  const cuts: number[][] = [];
  for (let first = 1; first < bytes.length - 1; first += 1) {
    for (let second = first + 1; second < bytes.length; second += 1) cuts.push([first, second]);
  }
  return cuts;
}

function everyByte(bytes: Uint8Array): number[][] {
  return [Array.from({ length: bytes.length - 1 }, (_, index) => index + 1)];
}

function expectCleanFrames(frames: readonly Frame[], settledText: string): void {
  let failed = false;
  for (const frame of frames) {
    expect(frame.displayText).not.toContain(NUL);
    expect(frame.displayText).not.toContain(REPLACEMENT);
    expect(frame.displayText).not.toContain('ERR');
    expect(settledText.startsWith(frame.displayText)).toBe(true);
    if (failed) expect(frame.ok).toBe(false);
    failed ||= !frame.ok;
  }
}

describe('stream partitions: /api/ask bytes cut at every simple boundary', () => {
  const failing = encoder.encode(`${ANSWER}${STREAM_ERR_SENTINEL}${ERROR_MESSAGE}`);
  const succeeding = encoder.encode(ANSWER);

  const cases: ReadonlyArray<readonly [string, (bytes: Uint8Array) => number[][]]> = [
    ['every single cut', everySingleCut],
    ['every pair of cuts', everyDoubleCut],
    ['one byte at a time', everyByte],
  ];

  for (const [name, cutsFor] of cases) {
    it(`settles on the same text and error after ${name}`, () => {
      const cutSets = cutsFor(failing);
      expect(cutSets.length).toBeGreaterThan(0);
      for (const cuts of cutSets) {
        const frames = replay(partitions(failing, cuts));
        expect(frames.at(-1), `cuts ${cuts.join(',')}`).toEqual({
          ok: false,
          displayText: ANSWER,
          errorMessage: ERROR_MESSAGE,
        });
        expectCleanFrames(frames, ANSWER);
      }
    });

    it(`keeps a clean answer intact after ${name}`, () => {
      const cutSets = cutsFor(succeeding);
      expect(cutSets.length).toBeGreaterThan(0);
      for (const cuts of cutSets) {
        const frames = replay(partitions(succeeding, cuts));
        expect(frames.at(-1), `cuts ${cuts.join(',')}`).toEqual({ ok: true, displayText: ANSWER });
        expectCleanFrames(frames, ANSWER);
      }
    });
  }

  it('shows no marker byte while the sentinel is still arriving', () => {
    for (let length = 1; length < STREAM_ERR_SENTINEL.length; length += 1) {
      const partial = `${ANSWER}${STREAM_ERR_SENTINEL.slice(0, length)}`;
      expect(parseStreamChunk(partial), `${length} marker characters`).toEqual({
        ok: true,
        displayText: ANSWER,
      });
    }
  });

  it('keeps ordinary text made of the marker letters and a colon', () => {
    const text = 'Stack: LAYER: ERR: ER: 0 errors';
    expect(parseStreamChunk(text)).toEqual({ ok: true, displayText: text });
    expect(parseStreamChunk(`${text} `)).toEqual({ ok: true, displayText: text });
  });

  it('keeps ordinary text that ends with a marker letter or a colon', () => {
    for (const tail of ['E', 'ER', 'ERR', 'ERR:', 'R:', ':']) {
      const text = `note ${tail}`;
      expect(parseStreamChunk(text), tail).toEqual({ ok: true, displayText: text });
    }
  });

  it('characterises a stream that ends inside the marker as the answer so far', () => {
    const truncated = encoder.encode(`${ANSWER}${NUL}ER`);
    const frames = replay([truncated]);
    expect(frames.at(-1)).toEqual({ ok: true, displayText: ANSWER });
  });

  it('keeps an error that arrives with no answer before it', () => {
    const bytes = encoder.encode(`${STREAM_ERR_SENTINEL}${ERROR_MESSAGE}`);
    for (const cuts of everySingleCut(bytes)) {
      const frames = replay(partitions(bytes, cuts));
      expect(frames.at(-1)).toEqual({ ok: false, displayText: '', errorMessage: ERROR_MESSAGE });
      for (const frame of frames) expect(frame.displayText).toBe('');
    }
  });
});
