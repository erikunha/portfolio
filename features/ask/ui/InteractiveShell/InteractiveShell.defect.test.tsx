import '@/__tests__/helpers/InteractiveShell.setup';
import '@/lib/errors/error-bridge.client';
import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { serverErrorCore } from '@/content/server-error-core';
import { SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';

const QUESTION = 'my key is sk-live-123, mail jane@example.com, what does erik build?';
const PAGE_QUERY = '?token=abc123';
const TYPED_SECRETS = ['sk-live-123', 'jane@example.com', 'what does erik build', 'abc123'];
const ui = shellUi[SITE_LOCALE.en];

type Reply = (signal: AbortSignal) => Response | Promise<Response>;

const openStream = (): Response => new Response(new ReadableStream<Uint8Array>({}));
const textReply: Reply = () => new Response('an answer');

describe('InteractiveShell when our own code fails', () => {
  let mounted: MountedClient | undefined;
  let reportError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
  let reports: string[];

  function serve(reply: Reply) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url !== '/api/log') return reply(init.signal as AbortSignal);
        reports.push(String(init.body));
        return new Response(null, { status: 204 });
      }),
    );
  }

  function breakDecoding(): TypeError {
    const defect = new TypeError('decode is broken');
    vi.stubGlobal(
      'TextDecoder',
      class {
        decode(): string {
          throw defect;
        }
      },
    );
    return defect;
  }

  const input = (container: HTMLElement, locale: SiteLocale = SITE_LOCALE.en) =>
    within(container).getByRole<HTMLInputElement>('textbox', { name: shellUi[locale].inputLabel });
  const feed = (container: HTMLElement, locale: SiteLocale = SITE_LOCALE.en) =>
    within(container).getByRole('log', { name: shellUi[locale].outputLabel }).textContent ?? '';

  async function ask(locale: SiteLocale = SITE_LOCALE.en): Promise<HTMLElement> {
    mounted = await renderShell(locale);
    await typeCommand(mounted.container, QUESTION);
    await submitCommand(mounted.container);
    return mounted.container;
  }

  async function settledWith(
    container: HTMLElement,
    message: string,
    locale: SiteLocale = SITE_LOCALE.en,
  ) {
    await vi.waitFor(() => expect(feed(container, locale)).toContain(message));
  }

  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', `/${PAGE_QUERY}`);
    reports = [];
    reportError = vi.fn((error: unknown) => {
      window.dispatchEvent(new ErrorEvent('error', { error, message: String(error) }));
    });
    vi.stubGlobal('reportError', reportError);
  });
  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'reports the defect once, takes the blame and restores the question in %s',
    async (locale) => {
      const defect = breakDecoding();
      serve(textReply);

      const container = await ask(locale);
      await settledWith(container, serverErrorCore[locale].message, locale);

      expect(reportError.mock.calls).toEqual([[defect]]);
      expect(feed(container, locale)).not.toContain(shellUi[locale].networkError);
      expect(input(container, locale).value).toBe(QUESTION);
    },
  );

  it('sends a report that carries nothing the visitor typed and no query string', async () => {
    breakDecoding();
    serve(textReply);

    const container = await ask();
    await settledWith(container, serverErrorCore[SITE_LOCALE.en].message);

    await vi.waitFor(() => expect(reports).toHaveLength(1));
    expect(reports[0]).toContain('decode is broken');
    for (const secret of TYPED_SECRETS) expect(reports[0]).not.toContain(secret);
  });

  it.each([
    ['online', true, ui.networkError],
    ['offline', false, ui.offline],
  ])('reports nothing when the request fails %s', async (_name, onLine, message) => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
    serve(() => Promise.reject(new TypeError('Failed to fetch')));

    await settledWith(await ask(), message);

    expect(reportError).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });

  it('reports nothing when the connection drops while the answer arrives', async () => {
    serve(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => controller.error(new TypeError('network error')),
          }),
        ),
    );

    await settledWith(await ask(), ui.networkError);

    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports nothing when the visitor stops the answer', async () => {
    serve(openStream);
    const container = await ask();

    await act(async () => {
      within(container).getByRole<HTMLButtonElement>('button', { name: ui.stopLabel }).click();
    });

    await settledWith(container, ui.stoppedBefore);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports nothing when the request times out', async () => {
    serve(
      (signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        }),
    );
    mounted = await renderShell(SITE_LOCALE.en);
    await typeCommand(mounted.container, QUESTION);
    vi.useFakeTimers();
    await submitCommand(mounted.container);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs);
    });

    expect(feed(mounted.container)).toContain(shellStates[SITE_LOCALE.en].timeoutName);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports nothing when the server refuses with 503', async () => {
    serve(() => Response.json({ error: 'the budget is spent' }, { status: 503 }));
    const container = await ask();

    await vi.waitFor(() => expect(input(container).value).toBe(QUESTION));

    expect(reportError).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });
});
