import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { serverErrorCore } from '@/content/server-error-core';
import { SHELL_LIMITS, ShellLineKind, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { type Line, TranscriptAction, transcriptReducer } from './transcript';
import { useAskStream } from './useAskStream.client';

const QUESTION = 'what does erik build?';
const COMMAND = `ask ${QUESTION}`;
const PARTIAL = 'half an answer';

describe.each(Object.values(SITE_LOCALE))(
  'a question whose transcript cannot be settled, in %s',
  (locale) => {
    const ui = shellUi[locale];
    const failure = new TypeError('settle is broken');
    const defectLine = expect.objectContaining({
      kind: ShellLineKind.Error,
      text: `${ui.errorPrefix} ${serverErrorCore[locale].message}`,
    });
    let broken: boolean;
    let lines: Line[];
    let reportError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
    let signals: AbortSignal[];

    beforeEach(() => {
      broken = true;
      lines = [];
      signals = [];
      reportError = vi.fn<(error: unknown) => void>();
      vi.stubGlobal('reportError', reportError);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    function serve(reply: () => Response) {
      const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
        signals.push(init.signal as AbortSignal);
        return reply();
      });
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    const endless = (text = '') =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            if (text) controller.enqueue(new TextEncoder().encode(text));
          },
        }),
      );

    function mount() {
      let ids = 0;
      const callbacks = { announce: vi.fn(), restoreInput: vi.fn(), onSettled: vi.fn() };
      const dispatch = (action: TranscriptAction) => {
        if (broken && action.type === TranscriptAction.Settle) throw failure;
        lines = transcriptReducer(lines, action);
      };
      const { result } = renderHook(() =>
        useAskStream({ locale, ui, nextId: () => ++ids, dispatch, ...callbacks }),
      );
      const ask = () =>
        act(async () => {
          void result.current.start(QUESTION, COMMAND);
          await flushMicrotasks();
        });
      return { result, ask, callbacks };
    }

    function expectAbandoned({ result, callbacks }: ReturnType<typeof mount>) {
      expect(result.current.busy).toBe(false);
      expect(result.current.typedFrom).toBeNull();
      expect(result.current.isActive()).toBe(false);
      expect(lines).toEqual([defectLine]);
      expect(callbacks.restoreInput).toHaveBeenCalledExactlyOnceWith(COMMAND);
      expect(callbacks.announce.mock.calls).not.toContainEqual([serverErrorCore[locale].message]);
      expect(callbacks.onSettled).toHaveBeenCalledTimes(1);
    }

    it('leaves the screen usable, says so and reports the defect once', async () => {
      serve(() => new Response(''));
      const shell = mount();

      await shell.ask();

      expectAbandoned(shell);
      expect(reportError.mock.calls).toEqual([[failure]]);
    });

    it('sends the next question', async () => {
      const fetchMock = serve(() => new Response(''));
      const shell = mount();
      await shell.ask();
      broken = false;

      await shell.ask();

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(shell.result.current.busy).toBe(false);
    });

    it('aborts the request when the visitor stops the answer', async () => {
      serve(() => endless(PARTIAL));
      const shell = mount();
      await shell.ask();
      let thrown: unknown;

      await act(async () => {
        try {
          shell.result.current.stop();
        } catch (error) {
          thrown = error;
        }
      });

      expect(thrown).toBe(failure);
      expect(signals.map((signal) => signal.aborted)).toEqual([true]);
      expectAbandoned(shell);
    });

    it('aborts the request when the answer times out', async () => {
      vi.useFakeTimers();
      serve(() => endless());
      const shell = mount();
      await act(async () => {
        void shell.result.current.start(QUESTION, COMMAND);
        await vi.advanceTimersByTimeAsync(0);
      });

      await act(async () => {
        await expect(vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs)).rejects.toBe(
          failure,
        );
      });

      expect(signals.map((signal) => signal.aborted)).toEqual([true]);
      expectAbandoned(shell);
    });
  },
);
