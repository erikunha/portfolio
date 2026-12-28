import { within } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, vi } from 'vitest';
import {
  buttonNamed,
  currentLabel,
  mobileViewport,
  setup,
  shellInput,
  stopButton,
  streamingResponse,
  submitQuestion,
} from '@/__tests__/helpers/InteractiveShell.setup';
import { fire, flushFrames } from '@/__tests__/helpers/render';
import { it } from '@/__tests__/helpers/settled-it';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';

describe('InteractiveShell r106 controls', () => {
  const { renderShell } = setup();
  it('does not submit when Enter confirms an IME composition', async () => {
    const fetchMock = vi.fn(async () => new Response('answer'));
    vi.stubGlobal('fetch', fetchMock);
    const container = await renderShell();
    const input = shellInput(container);
    const submit = vi.fn((event: Event) => event.preventDefault());
    expect(input.form).not.toBeNull();
    input.form?.addEventListener('submit', submit);
    const composing = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    const legacy = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    const plain = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    await act(async () => {
      fire(input, composing);
      fire(input, legacy);
      fire(input, plain);
    });
    expect(composing.defaultPrevented).toBe(true);
    expect(legacy.defaultPrevented).toBe(true);
    expect(plain.defaultPrevented).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['stream failure', () => streamingResponse(['Partial\x00ERR:upstream error'])],
    ['empty body', () => new Response(null)],
    ['HTTP failure', () => new Response('not json', { status: 503 })],
  ] as const)('reports %s and never reports answer complete', async (_name, response) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response()),
    );
    const container = await renderShell();
    await submitQuestion(container, 'a question');
    expect(container.querySelector('[data-kind="error"]')).not.toBeNull();
    expect(within(container).getByRole('status').textContent).not.toContain('answer complete');
    expect(within(container).getByRole('log').getAttribute('aria-busy')).toBe('false');
  });

  it('copies the actual header value and shows a failed copy with a retry', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValue(undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('answer', {
            headers: { 'X-Request-Id': 'server-reference-123' },
          }),
      ),
    );
    const ui = shellUi[SITE_LOCALE.en];
    const container = await renderShell();
    await submitQuestion(container, 'reference please');
    const user = setupUser();
    vi.stubGlobal('navigator', { clipboard: { writeText }, onLine: true });
    const copy = buttonNamed(container, ui.copy);
    expect(currentLabel(copy)).toBe(ui.copy);
    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith('server-reference-123');
    expect(within(container).getByRole('status').textContent).toContain(ui.copyFailedAnnouncement);
    await user.click(buttonNamed(container, ui.copy));
    expect(writeText).toHaveBeenCalledTimes(2);
    expect(currentLabel(buttonNamed(container, ui.copied))).toBe(ui.copied);
    expect(within(container).getByRole('status').textContent).toContain(ui.copiedAnnouncement);
  });

  it('shows a copy failure when the clipboard API is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('answer', {
            headers: { 'X-Request-Id': 'manual-copy-reference' },
          }),
      ),
    );
    const ui = shellUi[SITE_LOCALE.en];
    const container = await renderShell();
    await submitQuestion(container, 'copy without clipboard');
    const user = setupUser();
    vi.stubGlobal('navigator', { onLine: true });
    await user.click(buttonNamed(container, ui.copy));
    const receipt = within(container).getByRole('group', { name: ui.receiptLabel });
    expect(within(receipt).getByText(ui.copyFailedAnnouncement)).toBeVisible();
    expect(within(receipt).getByText('manual-copy-reference')).toBeVisible();
  });

  it.each([false, true])('returns focus on completion, mobile=%s', async (mobile) => {
    mobileViewport.value = mobile;
    let complete: () => void = () => undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('an answer'));
        complete = () => controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    const container = await renderShell();
    await submitQuestion(container, 'focus on completion');
    act(() => stopButton(container).focus());
    await act(async () => {
      complete();
    });
    expect(document.activeElement).toBe(shellInput(container));
    expect(within(container).getByRole('status').textContent).toContain('answer complete');
  });

  it.each(['log', 'shortcut', 'privacy link', 'input'])(
    'preserves focus on the %s when an answer completes',
    async (target) => {
      let complete: () => void = () => undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          complete = () => controller.close();
        },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body)),
      );
      const container = await renderShell();
      await submitQuestion(container, 'keep my focus');
      const ui = shellUi[SITE_LOCALE.en];
      const queries = within(container);
      const focused =
        target === 'log'
          ? queries.getByRole('log')
          : target === 'shortcut'
            ? queries.getByRole('button', { name: 'help' })
            : target === 'privacy link'
              ? queries.getByRole('link', { name: ui.email })
              : shellInput(container);
      act(() => focused.focus());
      expect(document.activeElement).toBe(focused);
      await act(async () => {
        complete();
      });
      expect(document.activeElement).toBe(focused);
      expect(within(container).getByRole('log').getAttribute('aria-busy')).toBe('false');
    },
  );

  it.each([0, 1, 20, 200])(
    'follows streamed output only while the reader stays at the end, gap=%s',
    async (gap) => {
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
        },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body)),
      );
      const container = await renderShell();
      await submitQuestion(container, 'stream while I read');
      const feed = within(container).getByRole('log');
      let scrollHeight = 1000;
      Object.defineProperties(feed, {
        scrollHeight: { configurable: true, get: () => scrollHeight },
        clientHeight: { configurable: true, value: 200 },
      });
      await act(async () => {
        feed.scrollTop = 800;
        fire(feed, new Event('scroll'));
        feed.scrollTop = 800 - gap;
        fire(feed, new Event('scroll'));
      });
      scrollHeight = 1400;
      await act(async () => {
        stream.enqueue(new TextEncoder().encode('New streamed output'));
      });
      await flushFrames();
      expect(feed.textContent).toContain('New streamed output');
      expect(feed.scrollTop).toBe(gap === 0 ? 1400 : 800 - gap);
      scrollHeight = 1600;
      await act(async () => {
        stream.close();
      });
      expect(feed.scrollTop).toBe(gap === 0 ? 1600 : 800 - gap);
      await act(async () => {
        feed.scrollTop = 1400;
        fire(feed, new Event('scroll'));
      });
      scrollHeight = 1800;
      await submitQuestion(container, 'help');
      expect(feed.scrollTop).toBe(1800);
    },
  );
});
