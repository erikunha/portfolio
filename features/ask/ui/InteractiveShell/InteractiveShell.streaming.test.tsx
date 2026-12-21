import { within } from '@testing-library/react';
import { afterEach, describe, expect, vi } from 'vitest';
import { streamingResponse, submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushFrames, flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { it, settleTestBodies } from '@/__tests__/helpers/settled-it';
import { renderShell as mountShell } from '@/__tests__/helpers/shell';

describe('InteractiveShell streaming behavior', () => {
  let mounted: MountedClient;

  afterEach(async () => {
    await settleTestBodies();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the answer progressively as the /api/ask stream arrives', async () => {
    let releaseSecondChunk: () => void = () => undefined;
    const secondChunkGate = new Promise<void>((r) => {
      releaseSecondChunk = r;
    });
    const enc = new TextEncoder();
    const gatedBody = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(enc.encode('Hello'));
        await secondChunkGate;
        controller.enqueue(enc.encode(' world'));
        controller.close();
      },
    });
    const fetchMock = vi.fn(
      async () =>
        new Response(gatedBody, { status: 200, headers: { 'Content-Type': 'text/plain' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    mounted = await mountShell();
    const { container } = mounted;

    await submitQuestion(container, 'what are your strengths?');
    await flushMicrotasks();
    await flushFrames();

    const feed = within(container).getByRole('log', { name: 'shell output' });
    expect(feed.textContent).toContain('Hello');
    expect(feed.textContent).not.toContain('world');

    releaseSecondChunk();
    await flushMicrotasks();
    await flushFrames();

    expect(fetchMock).toHaveBeenCalledWith('/api/ask', expect.objectContaining({ method: 'POST' }));
    expect(feed.textContent).toContain('Hello world');
  });

  it('renders streamed text into the feed', async () => {
    const fetchMock = vi.fn(async () => streamingResponse(['Hello ', 'from ', 'Claude']));
    vi.stubGlobal('fetch', fetchMock);

    mounted = await mountShell();
    const { container } = mounted;

    await submitQuestion(container, 'who are you');
    await flushMicrotasks();
    await flushFrames();
    await flushFrames();

    const feed = within(container).getByRole('log', { name: 'shell output' });

    expect(feed.children.length).toBeGreaterThan(0);
    expect(feed.textContent).toContain('Hello from Claude');

    await flushMicrotasks();
    await flushFrames();
    expect(feed.textContent).toContain('Hello from Claude');
  });

  it('keys history lines stably so reconciliation does not collapse them', async () => {
    const fetchMock = vi.fn(async () => streamingResponse(['final answer']));
    vi.stubGlobal('fetch', fetchMock);

    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    mounted = await mountShell();
    const { container } = mounted;

    await submitQuestion(container, 'a question');
    await flushMicrotasks();
    await flushFrames();
    await flushFrames();

    const keyWarnings = warnSpy.mock.calls.filter((c) => String(c[0]).includes('unique "key"'));
    expect(keyWarnings).toEqual([]);

    const feed = within(container).getByRole('log', { name: 'shell output' });
    expect(feed.textContent).toContain('a question');
    expect(feed.textContent).toContain('final answer');

    warnSpy.mockRestore();
  });
});

describe('shell feed accessibility', () => {
  let mounted: MountedClient;

  afterEach(async () => {
    await settleTestBodies();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderShell(): Promise<HTMLElement> {
    mounted = await mountShell();
    return mounted.container;
  }

  it('the shell feed is a labelled live region', async () => {
    const container = await renderShell();
    const feed = within(container).getByRole('log', { name: 'shell output' });
    expect(feed).toBeVisible();
    expect(feed.getAttribute('role')).toBe('log');
    expect(feed.getAttribute('aria-label')).toBe('shell output');
    expect(feed.getAttribute('aria-live')).toBe('polite');
  });

  it('the feed exposes aria-busy (false while idle)', async () => {
    const container = await renderShell();
    const feed = within(container).getByRole('log', { name: 'shell output' });
    expect(feed.getAttribute('aria-busy')).toBe('false');
  });

  it('the loading indicator is rendered aria-hidden while a response streams', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response('answer', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const container = await renderShell();

    await submitQuestion(container, 'a question');
    await flushMicrotasks();

    const feed = within(container).getByRole('log', { name: 'shell output' });
    expect(feed.getAttribute('aria-busy')).toBe('true');
    const loading = within(container).getByTestId('shell-line-loading');
    expect(loading).not.toBeNull();
    expect(loading?.getAttribute('aria-hidden')).toBe('true');

    release();
    await flushMicrotasks();
  });
});

describe('InteractiveShell multi-turn history', () => {
  let mounted: MountedClient;

  afterEach(async () => {
    await settleTestBodies();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('appends the second answer below the first in the log feed', async () => {
    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        callCount++;
        const answer = callCount === 1 ? 'First answer.' : 'Second answer.';
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(answer));
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }),
    );

    mounted = await mountShell();
    const { container } = mounted;

    await submitQuestion(container, 'first question');
    await flushMicrotasks();
    await flushFrames();
    await flushFrames();

    await submitQuestion(container, 'second question');
    await flushMicrotasks();
    await flushFrames();
    await flushFrames();

    const log = within(container).getByRole('log', { name: 'shell output' });
    const text = log.textContent ?? '';
    expect(text).toContain('First answer.');
    expect(text).toContain('Second answer.');
    const firstIdx = text.indexOf('First answer.');
    const secondIdx = text.indexOf('Second answer.');
    expect(firstIdx).toBeLessThan(secondIdx);
  });
});
