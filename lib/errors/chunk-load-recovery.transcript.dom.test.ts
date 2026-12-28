import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { contactContent } from '@/content/contact';
import { errorsClientContent } from '@/content/errors-client';
import { shellAnswersPath } from '@/content/shell-answers-path';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShell } from '@/features/ask/ui/InteractiveShell/InteractiveShell.client';
import { ContactResult } from '@/features/contact/ui/ContactForm/ContactResult';
import { CONTACT_STATUS } from '@/features/contact/ui/ContactForm/useContactSubmit';
import { preloadCities } from '@/features/contact/ui/ContactTimezone/ContactTimezone.cities.fake';
import { ContactTimezone } from '@/features/contact/ui/ContactTimezone/ContactTimezone.client';
import {
  CHUNK_RECOVERY_STORAGE_KEY,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';
import { setupUser } from '@/tests/support/user';

const HTTP_NOT_FOUND = 404;
const LOST = new Error('Failed to load chunk /_next/static/chunks/a.js');
const LOCALE = SITE_LOCALE.en;

function shell() {
  return createElement(InteractiveShell, {
    locale: LOCALE,
    ui: shellUi[LOCALE],
    chrome: shellChrome[LOCALE],
  });
}

function Lost(): never {
  throw LOST;
}

describe('chunk recovery on a page that holds something the reader would lose', () => {
  const reload = vi.fn();
  const stays = vi.fn();

  async function lose(): Promise<void> {
    recoverFromChunkLoadError(LOST, stays);
    await act(flushMicrotasks);
  }

  async function send(command: string): Promise<void> {
    await setupUser().type(screen.getByRole('textbox'), `${command}{Enter}`);
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('');
  }

  function answering(body: ReadableStream<Uint8Array> | string) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === shellAnswersPath(SITE_LOCALE.en)) return Response.json([]);
        return init?.method === 'HEAD'
          ? new Response(null, { status: HTTP_NOT_FOUND })
          : new Response(body, { status: 200 });
      }),
    );
  }

  beforeAll(preloadCities);
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.stubGlobal('location', { ...window.location, reload });
    answering('an answer to read');
  });
  afterEach(() => {
    reload.mockReset();
    stays.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the page while an answer is still streaming', async () => {
    answering(
      new ReadableStream<Uint8Array>({
        start: (controller) => controller.enqueue(new TextEncoder().encode('half an')),
      }),
    );
    render(shell());
    await send('what do you do');

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY)).toBeNull();
  });

  it('keeps the page after a command whose output is on screen', async () => {
    render(shell());
    await send('help');

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it.each([CONTACT_STATUS.SUCCESS, CONTACT_STATUS.QUEUED])(
    'keeps the page while the contact result %s is on screen',
    async (status) => {
      render(
        createElement(ContactResult, {
          copy: contactContent[LOCALE],
          status,
          receipt: null,
          onDismiss: () => undefined,
        }),
      );

      await lose();

      expect(reload).not.toHaveBeenCalled();
      expect(stays).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the page after the reader picked a time zone without typing anything else', async () => {
    render(createElement(ContactTimezone, { copy: contactContent[LOCALE].timezone }));
    const zones = screen.getByRole<HTMLInputElement>('combobox');
    await setupUser().type(zones, 'tokyo{Enter}');
    expect(zones.value).toBe('');

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('still reloads by itself while the time zone panel shows the detected zone', async () => {
    render(createElement(ContactTimezone, { copy: contactContent[LOCALE].timezone }));

    await lose();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('offers the reload in the broken section and leaves the answer on screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(shell());
    await send('what do you do');
    await screen.findByText('an answer to read');
    vi.stubGlobal('recoverChunk', recoverFromChunkLoadError);

    const section = { locale: LOCALE, children: createElement(Lost) };
    render(createElement(ErrorBoundary, section));
    await act(flushMicrotasks);

    expect(reload).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: errorsClientContent[LOCALE].reloadLabel }),
    ).toBeTruthy();
    expect(screen.getByText('an answer to read')).toBeTruthy();
  });

  it.each([
    ['nobody used the shell', null],
    ['the reader cleared the shell', 'clear'],
  ])('still reloads by itself when %s', async (_case, command) => {
    render(shell());
    if (command) {
      await send('help');
      await send(command);
    }

    await lose();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(stays).not.toHaveBeenCalled();
  });
});
