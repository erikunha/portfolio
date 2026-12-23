import { within } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, vi } from 'vitest';
import {
  buttonNamed,
  mobileViewport,
  setup,
  shellInput,
  stopButton,
  streamingResponse,
  submitQuestion,
} from '@/__tests__/helpers/InteractiveShell.setup';
import { flushFrames } from '@/__tests__/helpers/render';
import { it } from '@/__tests__/helpers/settled-it';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';

describe('InteractiveShell r106 controls', () => {
  const { renderShell } = setup();
  it.each([false, true])('stops thinking and returns focus, mobile=%s', async (mobile) => {
    mobileViewport.value = mobile;
    let signal: AbortSignal | undefined;
    let resolveFetch: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url, init: RequestInit) => {
        signal = init.signal as AbortSignal;
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }),
    );
    const container = await renderShell();
    act(() => shellInput(container).focus());
    await submitQuestion(container, 'question to restore');
    expect(within(container).getByRole('status').textContent).toContain('thinking');
    const stop = stopButton(container);
    await setupUser().click(stop);
    expect(signal?.aborted).toBe(true);
    expect(shellInput(container).value).toBe('question to restore');
    expect(document.activeElement).toBe(shellInput(container));
    expect(within(container).getByRole('log').getAttribute('aria-busy')).toBe('false');
    expect(within(container).getByRole('status').textContent).toContain('stopped before');
    expect(within(container).queryByTestId('shell-receipt')).toBeNull();
    await act(async () => {
      resolveFetch(streamingResponse(['late answer']));
    });
    expect(container.textContent).not.toContain('late answer');
  });

  it('puts the stop control in the answer area, so the input row never changes while thinking', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const container = await renderShell();
    expect(within(container).queryByRole('button', { name: 'Stop answer' })).toBeNull();
    const rowCount = () => container.querySelector('.interactive-shell')?.children.length;
    const rowsIdle = rowCount();

    await submitQuestion(container, 'question in flight');

    const stop = stopButton(container);
    expect(stop.closest('.shell-feed-wrap')).not.toBeNull();
    expect(stop.closest('[role="log"]')).toBeNull();
    expect(container.querySelector('.shell-form button')).toBeNull();
    expect(rowCount()).toBe(rowsIdle);
  });

  it('stops a live stream, keeps partial text and the real reference, and ignores queued frames', async () => {
    let signal: AbortSignal | undefined;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('Partial answer'));
      },
      cancel,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init: RequestInit) => {
        signal = init.signal as AbortSignal;
        return new Response(body, { headers: { 'X-Request-Id': 'real-request-42' } });
      }),
    );
    const container = await renderShell();
    await submitQuestion(container, 'stream a response');
    await flushFrames();
    expect(within(container).getByRole('log').textContent).toContain('Partial answer');
    expect(within(container).getByRole('status').textContent).toContain('answer started');
    await setupUser().click(stopButton(container));
    await flushFrames();
    expect(signal?.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
    expect(within(container).getByRole('log').textContent).toContain('Partial answer');
    expect(within(container).getByRole('status').textContent).toContain('incomplete');
    expect(
      within(container).getByRole('group', { name: 'Privacy receipt for this conversation' })
        .textContent,
    ).toContain('real-request-42');
    expect(container.querySelector('[data-testid="shell-line-loading"]')).toBeNull();
  });

  it('keeps drafts usable while guarding duplicate submits and inert chip activation', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    const container = await renderShell();
    await submitQuestion(container, 'first question');
    expect(shellInput(container).disabled).toBe(false);
    await submitQuestion(container, 'draft follow-up');
    await setupUser().click(buttonNamed(container, 'whois'));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(within(container).getByRole('status').textContent).toContain('Answer in progress');
    expect(shellInput(container).value).toBe('draft follow-up');
    await setupUser().click(stopButton(container));
    expect(shellInput(container).value).toBe('draft follow-up');
  });

  it('refuses a command typed mid-answer with the busy notice and lets the stream finish', async () => {
    let answer: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        answer = controller;
        controller.enqueue(new TextEncoder().encode('Partial answer'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    const container = await renderShell();
    await submitQuestion(container, 'stream a response');
    await flushFrames();
    expect(within(container).getByRole('log').textContent).toContain('Partial answer');

    await submitQuestion(container, 'help');

    expect(within(container).getByRole('status').textContent).toBe(shellUi[SITE_LOCALE.en].busy);
    expect(shellInput(container).value).toBe('help');
    await act(async () => {
      answer?.enqueue(new TextEncoder().encode(' and the rest'));
      answer?.close();
    });
    await flushFrames();
    expect(within(container).getByRole('log').textContent).toContain('Partial answer and the rest');
  });

  it('uses the real 429 error without inventing a retry duration, then runs local commands', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json(
        { error: 'rate limit exceeded, try again in an hour' },
        { status: 429, headers: { 'X-Request-Id': 'limited-request' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const container = await renderShell();
    await submitQuestion(container, 'limited question');
    expect(container.querySelector('[data-kind="error"]')?.textContent).toContain(
      'try again in an hour',
    );
    expect(within(container).getByRole('status').textContent).toContain('try again in an hour');
    expect(shellInput(container).value).toBe('limited question');
    expect(within(container).queryByTestId('shell-receipt')).toBeNull();
    await submitQuestion(container, 'help');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(within(container).getByRole('log').textContent).toContain('commands:');
  });
});
