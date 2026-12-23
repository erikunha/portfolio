import '@/__tests__/helpers/InteractiveShell.setup';
import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessibleText } from '@/__tests__/helpers/accessibility-tree';
import { flushFrames, flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';

const QUESTION = 'o que o Erik faz?';
const ANSWER = 'ação 🎸';
const ERROR_MESSAGE = 'quebrou';
const NUL = '\x00';
const REPLACEMENT = '�';
const encoder = new TextEncoder();
const BYTES = encoder.encode(`${ANSWER}${STREAM_ERR_SENTINEL}${ERROR_MESSAGE}`);

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function split(bytes: Uint8Array, cuts: readonly number[]): Uint8Array[] {
  const edges = [0, ...cuts, bytes.length];
  return edges.slice(1).map((end, index) => bytes.slice(edges[index], end));
}

const BYTE_CUTS = Array.from({ length: BYTES.length - 1 }, (_, index) => index + 1);
const PARTITIONS = [
  ...BYTE_CUTS.map((cut) => ({ label: `cut at byte ${cut}`, cuts: [cut] })),
  { label: 'one byte at a time', cuts: BYTE_CUTS },
];

describe('InteractiveShell shows a streamed answer cut at any byte', () => {
  let mounted: MountedClient | undefined;

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function play(cuts: readonly number[]) {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );
    mounted = await renderShell();
    const container = mounted.container;
    const log = within(container).getByRole('log', { name: 'shell output' });
    await typeCommand(container, QUESTION);
    await submitCommand(container);
    await flushMicrotasks();
    const seen: string[] = [];
    for (const chunk of split(BYTES, cuts)) {
      await act(async () => controller?.enqueue(chunk));
      await flushMicrotasks();
      await flushFrames();
      seen.push(container.textContent ?? '');
    }
    await act(async () => controller?.close());
    await flushMicrotasks();
    await flushFrames();
    const settled = accessibleText(log);
    mounted.unmount();
    mounted = undefined;
    return { seen, settled };
  }

  let reference: Awaited<ReturnType<typeof play>> | undefined;

  it('settles on the same answer and error line for every single cut and for one byte at a time', async () => {
    reference ??= await play([]);
    expect(occurrences(reference.settled, ANSWER)).toBe(1);
    expect(occurrences(reference.settled, ERROR_MESSAGE)).toBe(1);
    for (const text of [...reference.seen, reference.settled]) {
      expect(text).not.toContain(NUL);
      expect(text).not.toContain(REPLACEMENT);
      expect(text).not.toContain('ERR:');
    }
  });

  it.each(PARTITIONS)('matches the full stream ($label)', async ({ cuts }) => {
    reference ??= await play([]);
    expect(occurrences(reference.settled, ANSWER)).toBe(1);
    expect(occurrences(reference.settled, ERROR_MESSAGE)).toBe(1);
    const { seen, settled } = await play(cuts);
    expect(settled).toBe(reference.settled);
    for (const text of [...seen, settled]) {
      expect(text).not.toContain(NUL);
      expect(text).not.toContain(REPLACEMENT);
      expect(text).not.toContain('ERR:');
    }
  });
});
