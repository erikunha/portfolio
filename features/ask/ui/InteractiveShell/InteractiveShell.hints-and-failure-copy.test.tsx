import { within } from '@testing-library/react';
import { afterEach, describe, expect, vi } from 'vitest';
import { streamingResponse, submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { it, settleTestBodies } from '@/__tests__/helpers/settled-it';
import { renderShell as mountShell } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { GOLDEN_FRAMES } from '@/features/ask/testing/golden-frames';
import { GUARD_ABORT_PREFIX } from '@/lib/http/stream-protocol';
import { setupUser } from '@/tests/support/user';

describe('shell input hint states', () => {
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

  it('keeps a visible hint while the empty input holds focus', async () => {
    const { shellUi } = await import('@/content/shell-ui');
    const container = await renderShell();
    const user = setupUser();
    const input = within(container).getByRole('textbox', {
      name: shellUi[SITE_LOCALE.en].inputLabel,
    });

    const idleHint = within(container).getByTestId('shell-placeholder');
    expect(idleHint, 'the idle shell must offer a suggestion').not.toBeNull();
    expect(
      within(idleHint).getByTestId('shell-cursor'),
      'the idle hint runs the typing animation',
    ).not.toBeNull();

    await user.click(input);
    expect(input).toHaveFocus();

    const focusedHint = within(container).getByTestId('shell-placeholder');
    expect(focusedHint, 'a focused empty input must keep a visible hint').not.toBeNull();
    expect(focusedHint.textContent).toBe(shellUi[SITE_LOCALE.en].placeholder);
    expect(
      within(focusedHint).queryByTestId('shell-cursor'),
      'the typing animation must not run while the input holds focus',
    ).toBeNull();
  });

  it('keeps a visible hint while an answer streams', async () => {
    const { shellUi } = await import('@/content/shell-ui');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await gate;
        return new Response('answer', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      }),
    );

    const container = await renderShell();
    await submitQuestion(container, 'a question');
    await flushMicrotasks();

    const hint = within(container).getByTestId('shell-placeholder');
    expect(hint, 'the empty input must keep a visible hint while an answer streams').not.toBeNull();
    expect(hint.textContent).toBe(shellUi[SITE_LOCALE.en].placeholder);
    expect(
      within(hint).queryByTestId('shell-cursor'),
      'the typing animation must not run while an answer streams',
    ).toBeNull();

    release();
    await flushMicrotasks();
  });
});

describe('InteractiveShell failure copy', () => {
  let mounted: MountedClient;

  afterEach(async () => {
    await settleTestBodies();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function failWith(locale: SiteLocale, response: () => Response | Promise<Response>) {
    vi.stubGlobal('fetch', vi.fn(response));
    mounted = await mountShell(locale);
    await submitQuestion(mounted.container, 'a question');
    const feed = within(mounted.container).getByRole('log', { name: shellUi[locale].outputLabel });
    return feed.querySelector('[data-kind="error"]')?.textContent ?? '';
  }

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'words a guard abort as a withheld answer, never as the guard reason (%s)',
    async (locale) => {
      const line = await failWith(locale, () =>
        streamingResponse([...GOLDEN_FRAMES.guardAbort.chunks]),
      );
      expect(line).toContain(shellUi[locale].answerWithheld);
      expect(line, 'the guard reason is internal detail').not.toContain('leak');
      expect(line).not.toContain(GUARD_ABORT_PREFIX);
    },
  );

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'words an HTTP failure with no readable detail in the page language (%s)',
    async (locale) => {
      const line = await failWith(locale, () => new Response('', { status: 504, statusText: '' }));
      expect(line, 'a bare status name tells the visitor nothing to do').toContain(
        shellUi[locale].serverError,
      );
      expect(line).not.toMatch(/HTTP|Internal Server Error|Gateway Time-out/);
    },
  );

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'ignores an English envelope message and words an oversized request itself (%s)',
    async (locale) => {
      const line = await failWith(
        locale,
        () =>
          new Response(
            JSON.stringify({
              ok: false,
              error: {
                code: 'payload_too_large',
                message: 'request body exceeds the 8192-byte limit',
              },
            }),
            { status: 413, headers: { 'Content-Type': 'application/json' } },
          ),
      );
      expect(line).toContain(shellUi[locale].requestTooLarge);
      expect(line, 'the byte limit is an internal detail').not.toContain('8192');
    },
  );

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'does not print the text of an unexpected exception (%s)',
    async (locale) => {
      const line = await failWith(locale, () => {
        throw new RangeError('Invalid array length at fetchInternals');
      });
      expect(line).toContain(shellUi[locale].networkError);
      expect(line).not.toContain('fetchInternals');
    },
  );

  it('keeps a localized server detail on a plain-string error body', async () => {
    const line = await failWith(
      SITE_LOCALE.pt,
      () =>
        new Response(JSON.stringify({ error: 'pergunta identica: espere' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    expect(line).toContain('pergunta identica: espere');
  });
});
