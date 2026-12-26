import { within } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, vi } from 'vitest';
import {
  setup,
  shellInput,
  stopButton,
  streamingResponse,
  submitQuestion,
} from '@/__tests__/helpers/InteractiveShell.setup';
import { fire, flushFrames } from '@/__tests__/helpers/render';
import { it } from '@/__tests__/helpers/settled-it';
import { setupUser } from '@/tests/support/user';

describe('InteractiveShell r106 controls', () => {
  const { renderShell } = setup();
  it('renders the contact address in a shell error as a mailto link', async () => {
    const address = 'erikhenriquealvescunha@gmail.com';
    const fetchMock = vi.fn(async () =>
      Response.json(
        { error: `AI answers are paused for this month. Email ${address} instead.` },
        { status: 503 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const container = await renderShell();
    await submitQuestion(container, 'budget question');
    const line = container.querySelector('[data-kind="error"]');
    const link = within(line as HTMLElement).getByRole('link', { name: address });
    expect(link?.getAttribute('href')).toBe(`mailto:${address}`);
    expect(link?.textContent).toBe(address);
    expect(line?.textContent).toContain('AI answers are paused for this month. Email');
    expect(line?.textContent).toContain('instead.');
  });

  it('keeps shell error text without the address as plain text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'rate limit exceeded' }, { status: 429 })),
    );
    const container = await renderShell();
    await submitQuestion(container, 'limited question');
    expect(container.querySelector('[data-kind="error"] a')).toBeNull();
  });

  it('reports an offline failure, restores the question and leaves local commands usable', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    const container = await renderShell();
    act(() => shellInput(container).focus());
    await submitQuestion(container, 'offline question');
    expect(container.querySelector('[data-kind="error"]')?.textContent).toContain('offline');
    expect(within(container).getByRole('status').textContent).not.toContain('offline');
    expect(shellInput(container).value).toBe('offline question');
    expect(document.activeElement).toBe(shellInput(container));
    expect(within(container).queryByTestId('shell-receipt')).toBeNull();
    await submitQuestion(container, 'whois');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(within(container).getByRole('log').textContent).toContain('erik');
  });

  it('aborts a hung request after the named timeout and allows retry', async () => {
    const { SHELL_LIMITS } = await import('@/content/shell-ui');
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url, init: RequestInit) => {
        signal = init.signal as AbortSignal;
        return new Promise<Response>(() => undefined);
      }),
    );
    const container = await renderShell();
    vi.useFakeTimers();
    await submitQuestion(container, 'slow question');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs);
    });
    expect(signal?.aborted).toBe(true);
    expect(container.querySelector('[data-kind="error"]')?.textContent).toContain('went quiet');
    expect(within(container).getByRole('status').textContent).not.toContain('went quiet');
    expect(shellInput(container).value).toBe('slow question');
    expect(within(container).getByRole('log').getAttribute('aria-busy')).toBe('false');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamingResponse(['retry worked'])),
    );
    await submitQuestion(container, 'retry');
    await act(async () => {
      vi.advanceTimersToNextFrame();
    });
    expect(within(container).getByRole('log').textContent).toContain('retry worked');
  });

  it('keeps a streaming answer alive past the total budget while chunks keep arriving', async () => {
    const { SHELL_LIMITS } = await import('@/content/shell-ui');
    const enc = new TextEncoder();
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        controller.enqueue(enc.encode('chunk0 '));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    const container = await renderShell();
    vi.useFakeTimers();
    await submitQuestion(container, 'long answer');
    const step = Math.floor(SHELL_LIMITS.requestTimeoutMs * 0.6);
    for (let index = 1; index <= 3; index++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(step);
        controllerRef?.enqueue(enc.encode(`chunk${index} `));
        await vi.advanceTimersByTimeAsync(0);
      });
    }
    expect(container.querySelector('[data-kind="error"]')).toBeNull();
    expect(within(container).getByRole('log').getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs);
    });
    expect(container.querySelector('[data-kind="error"]')?.textContent).toContain('went quiet');
  });

  it('restores the question when a stream with partial text is stopped', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('Partial answer'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    const container = await renderShell();
    await submitQuestion(container, 'question to keep');
    await flushFrames();
    await setupUser().click(stopButton(container));
    expect(within(container).getByRole('log').textContent).toContain('incomplete');
    expect(shellInput(container).value).toBe('question to keep');
  });

  it('re-engages scroll-follow when a command is submitted after scrolling up', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('answer')),
    );
    const container = await renderShell();
    const feed = within(container).getByRole('log');
    let scrollTop = 0;
    Object.defineProperty(feed, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(feed, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(feed, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    await act(async () => {
      fire(feed, new Event('scroll', { bubbles: true }));
    });
    expect(scrollTop).toBe(0);
    await submitQuestion(container, 'new question');
    expect(scrollTop).toBe(900);
  });
});
