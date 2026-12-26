import { act, renderHook, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { askQuestion, renderShell } from '@/__tests__/helpers/shell';
import { SHELL_LIMITS, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { TranscriptAction } from './transcript';
import { useAskStream } from './useAskStream.client';

const QUESTION = 'what does erik build?';
const COMMAND = `ask ${QUESTION}`;
const PARTIAL = 'half an answer';
const ui = shellUi[SITE_LOCALE.en];
const settleFailure = new TypeError('settle is broken');

type Shell = ReturnType<typeof mount>;

let signal: AbortSignal | undefined;
let cancelled: ReturnType<typeof vi.fn<() => void>>;
let finishBody: () => void;
let brokenSettle: boolean;

function serve(reply: () => Response | Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      signal = init.signal as AbortSignal;
      return reply();
    }),
  );
}

const openAnswer = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start: (controller) => {
        finishBody = () => controller.close();
        controller.enqueue(new TextEncoder().encode(PARTIAL));
      },
      cancel: cancelled,
    }),
  );

const closedAnswer = (text: string) => new Response(new Blob([text]).stream());

function breakDecoding() {
  vi.stubGlobal(
    'TextDecoder',
    class {
      decode(): string {
        throw new TypeError('decode is broken');
      }
    },
  );
}

function mount() {
  let ids = 0;
  const dispatch = (action: TranscriptAction) => {
    if (brokenSettle && action.type === TranscriptAction.Settle) throw settleFailure;
  };
  const { result, unmount } = renderHook(() =>
    useAskStream({
      locale: SITE_LOCALE.en,
      ui,
      nextId: () => ++ids,
      dispatch,
      announce: vi.fn(),
      restoreInput: vi.fn(),
      onSettled: vi.fn(),
    }),
  );
  const ask = () =>
    act(async () => {
      void result.current.start(QUESTION, COMMAND);
      await flushMicrotasks();
    });
  return { result, unmount, ask };
}

async function stop({ result }: Shell) {
  await act(async () => result.current.stop());
}

const closeBody = () =>
  act(async () => {
    finishBody();
    await flushMicrotasks();
  });

describe('a turn that ends without a complete answer stops its request', () => {
  beforeEach(() => {
    signal = undefined;
    brokenSettle = false;
    cancelled = vi.fn<() => void>();
    vi.stubGlobal('reportError', vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each<[string, (shell: Shell) => Promise<void>]>([
    ['the visitor stops it', stop],
    ['the shell unmounts', async (shell) => act(async () => shell.unmount())],
    [
      'the visitor stops it and the transcript cannot be settled',
      async (shell) => {
        brokenSettle = true;
        await expect(stop(shell)).rejects.toBe(settleFailure);
      },
    ],
  ])('cancels the stream when %s', async (_name, end) => {
    serve(openAnswer);
    const shell = mount();
    await shell.ask();
    expect(signal?.aborted).toBe(false);

    await end(shell);

    expect(signal?.aborted).toBe(true);
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('cancels the stream when the answer goes quiet for too long', async () => {
    vi.useFakeTimers();
    serve(openAnswer);
    const shell = mount();
    await act(async () => {
      void shell.result.current.start(QUESTION, COMMAND);
      await vi.advanceTimersByTimeAsync(0);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs);
    });

    expect(signal?.aborted).toBe(true);
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('cancels the stream when our own code fails while the answer arrives', async () => {
    breakDecoding();
    serve(openAnswer);
    const shell = mount();

    await shell.ask();

    expect(signal?.aborted).toBe(true);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(shell.result.current.busy).toBe(false);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ['the server refuses the question', () => Response.json({ error: 'no' }, { status: 500 })],
    ['the answer has no body', () => new Response(null)],
    ['the server reports a failure', () => closedAnswer(`${STREAM_ERR_SENTINEL}broke`)],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('leaves no live request when %s', async (_name, reply) => {
    serve(reply);
    const shell = mount();

    await shell.ask();

    await vi.waitFor(() => expect(shell.result.current.isActive()).toBe(false));
    expect(signal?.aborted).toBe(true);
  });

  it('keeps the request alive when a new command arrives, which is refused', async () => {
    serve(openAnswer);
    const mounted = await renderShell();
    await askQuestion(mounted.container, COMMAND);

    await askQuestion(mounted.container, 'clear');

    expect(within(mounted.container).getByRole('status').textContent).toBe(ui.busy);
    expect(signal?.aborted).toBe(false);
    expect(cancelled).not.toHaveBeenCalled();
    mounted.unmount();
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('leaves no live request when the settled answer cannot be written', async () => {
    serve(openAnswer);
    const shell = mount();
    await shell.ask();
    brokenSettle = true;

    await closeBody();

    expect(signal?.aborted).toBe(true);
    expect(shell.result.current.busy).toBe(false);
  });
});
