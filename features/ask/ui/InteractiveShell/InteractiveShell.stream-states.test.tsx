import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, vi } from 'vitest';
import { streamingResponse, submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushFrames, flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { it, settleTestBodies } from '@/__tests__/helpers/settled-it';
import { renderShell as mountShell } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';

describe('InteractiveShell stream states', () => {
  let mounted: MountedClient;

  afterEach(async () => {
    await settleTestBodies();
    vi.useRealTimers();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderShell(locale: SiteLocale = SITE_LOCALE.en): Promise<HTMLElement> {
    mounted = await mountShell(locale);
    return mounted.container;
  }

  function loadingLine(container: HTMLElement): Element | null {
    return container.querySelector('[data-testid="shell-line-loading"]');
  }

  describe('copy', () => {
    it.each(Object.values(SITE_LOCALE))(
      'parses and keeps its placeholders in %s',
      async (locale) => {
        const { ShellStatesSchema } = await import('@/content/shell-states.schema');
        const { shellStates, SHELL_STATE_TOKEN } = await import('@/content/shell-ui');
        const copy = ShellStatesSchema.parse(shellStates[locale]);
        expect(copy.thinkingElapsed).toContain(SHELL_STATE_TOKEN.seconds);
        expect(copy.timeoutBody).toContain(SHELL_STATE_TOKEN.seconds);
        expect(copy.slowDown).toContain(SHELL_STATE_TOKEN.left);
        expect(Object.values(copy).join(' ')).not.toMatch(/[\u2013\u2014]/);
      },
    );
  });

  describe('E3 stderr', () => {
    const address = 'erikhenriquealvescunha@gmail.com';

    it.each([
      [SITE_LOCALE.en, 'temporarily unavailable', 'try: cat stack.md (works offline) or write to'],
      [
        SITE_LOCALE.pt,
        'temporariamente indisponível',
        'tente: cat stack.md (funciona offline) ou escreva para',
      ],
    ] as const)(
      'prints the status command, a local fallback and the request id in %s',
      async (locale, message, tryText) => {
        vi.stubGlobal(
          'fetch',
          vi.fn(async () =>
            Response.json(
              { error: message },
              { status: 503, headers: { 'X-Request-Id': 'req-503' } },
            ),
          ),
        );
        const container = await renderShell(locale);
        await submitQuestion(container, 'qual a stack dele?');
        const lines = Array.from(within(container).getByRole('log').children);
        const errorIndex = lines.findIndex((line) => line.getAttribute('data-kind') === 'error');
        const error = lines[errorIndex];
        expect(error?.textContent).toBe(`ask: 503 ${message}`);
        expect(error?.querySelector('strong')?.textContent).toBe('ask: 503');
        const hint = lines[errorIndex + 1];
        expect(hint?.getAttribute('data-kind')).toBe('hint');
        expect(hint?.textContent).toBe(`${tryText} ${address}`);
        expect(hint?.querySelector('code')?.textContent).toBe('cat stack.md');
        expect(within(hint as HTMLElement).getByRole('link', { name: address })).toHaveAttribute(
          'href',
          `mailto:${address}`,
        );
        expect(lines[errorIndex + 2]).toBeUndefined();
        expect(within(container).queryByTestId('shell-receipt')).toBeNull();
      },
    );

    it('keeps 4xx errors to the status line without a fallback suggestion', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ error: 'question is required' }, { status: 400 })),
      );
      const container = await renderShell();
      await submitQuestion(container, 'x');
      expect(container.querySelector('[data-kind="error"]')?.textContent).toBe(
        'ask: 400 question is required',
      );
      expect(container.querySelector('[data-kind="hint"]')).toBeNull();
    });

    it('still offers the offline fallback when the server message names the address', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          Response.json({ error: `paused. Email ${address} instead.` }, { status: 503 }),
        ),
      );
      const container = await renderShell();
      await submitQuestion(container, 'x');
      expect(container.querySelector('[data-kind="hint"] code')?.textContent).toBe('cat stack.md');
    });

    it('says what to do when the body has no message, never a bare status label', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('', { status: 502 })),
      );
      const container = await renderShell();
      await submitQuestion(container, 'x');
      expect(container.querySelector('[data-kind="error"]')?.textContent).toBe(
        `ask: 502 ${shellUi[SITE_LOCALE.en].serverError}`,
      );
    });
  });

  describe('E4 rate limit', () => {
    const TOTAL_SECONDS = 2280;
    const COUNTDOWN_BAR = /^\[([#.]{20})\]$/;

    function limitedResponse(retryAfter?: string): Response {
      return Response.json(
        { error: 'rate limit exceeded: try again in an hour' },
        {
          status: 429,
          headers: {
            'X-Request-Id': 'limited-request',
            ...(retryAfter === undefined ? {} : { 'Retry-After': retryAfter }),
          },
        },
      );
    }

    async function askLimited(retryAfter?: string, locale?: SiteLocale): Promise<HTMLElement> {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => limitedResponse(retryAfter)),
      );
      const container = await renderShell(locale);
      vi.useFakeTimers();
      await submitQuestion(container, 'limited question');
      return container;
    }

    function visible(container: HTMLElement): HTMLElement {
      const node = container.querySelector<HTMLElement>('[data-kind="ratelimit"] [aria-hidden]');
      expect(node).not.toBeNull();
      return node as HTMLElement;
    }

    function bar(container: HTMLElement): string {
      const text = within(visible(container)).getByText(COUNTDOWN_BAR).textContent ?? '';
      const match = COUNTDOWN_BAR.exec(text);
      expect(match, `bar text ${text}`).not.toBeNull();
      return match?.[1] ?? '';
    }

    it('turns Retry-After into a visible countdown that keeps the local commands in reach', async () => {
      const container = await askLimited(String(TOTAL_SECONDS));
      const headline = visible(container).querySelector('strong');
      expect(headline?.textContent).toBe('! slow down: 38 min until the next question');
      expect(bar(container)).toBe('.'.repeat(20));
      expect(visible(container).textContent).toContain('help, contact and whoami still work.');
      expect(container.querySelector('[data-kind="error"]')).toBeNull();
      expect(within(container).queryByTestId('shell-receipt')).toBeNull();
      expect(
        within(container).getByRole('textbox', { name: shellUi[SITE_LOCALE.en].inputLabel }),
      ).toHaveValue('limited question');
    });

    it('fills the bar and lowers the minutes as time passes', async () => {
      const container = await askLimited(String(TOTAL_SECONDS));
      await act(async () => {
        await vi.advanceTimersByTimeAsync((TOTAL_SECONDS / 2) * 1000);
      });
      expect(visible(container).querySelector('strong')?.textContent).toBe(
        '! slow down: 19 min until the next question',
      );
      expect(bar(container)).toBe(`${'#'.repeat(10)}${'.'.repeat(10)}`);
    });

    it('counts the last minute in seconds and says when asking works again', async () => {
      const container = await askLimited('45');
      expect(visible(container).querySelector('strong')?.textContent).toBe(
        '! slow down: 45 s until the next question',
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(45_000);
      });
      expect(visible(container).querySelector('strong')?.textContent).toBe(
        '> ready: you can ask again',
      );
      expect(bar(container)).toBe('#'.repeat(20));
    });

    it('announces the wait once and keeps the ticking text out of assistive tech', async () => {
      const container = await askLimited(String(TOTAL_SECONDS));
      const announced = within(container).getByRole('status').textContent;
      expect(announced).toContain('! slow down: 38 min until the next question');
      const staticText = container.querySelector('[data-kind="ratelimit"] .sr-only')?.textContent;
      expect(staticText).toContain('! slow down: 38 min until the next question');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600_000);
      });
      expect(container.querySelector('[data-kind="ratelimit"] .sr-only')?.textContent).toBe(
        staticText,
      );
      expect(within(container).getByRole('status').textContent).toBe(announced);
      expect(visible(container).getAttribute('aria-hidden')).toBe('true');
      expect(container.querySelector('[data-kind="ratelimit"]')?.getAttribute('role')).toBeNull();
    });

    it('speaks Portuguese', async () => {
      const container = await askLimited(String(TOTAL_SECONDS), SITE_LOCALE.pt);
      expect(visible(container).querySelector('strong')?.textContent).toBe(
        '! vá com calma: 38 min até a próxima pergunta',
      );
    });

    it('stops ticking when the shell unmounts', async () => {
      const container = await askLimited(String(TOTAL_SECONDS));
      expect(container.querySelector('[data-kind="ratelimit"]')).not.toBeNull();
      const pending = vi.getTimerCount();
      mounted.unmount();
      expect(vi.getTimerCount()).toBeLessThan(pending);
    });

    it.each([
      ['absent', undefined],
      ['zero', '0'],
      ['negative', '-5'],
      ['a date', 'Wed, 21 Oct 2026 07:28:00 GMT'],
      ['fractional', '12.5'],
      ['text', 'soon'],
    ])('invents no duration when Retry-After is %s', async (_name, header) => {
      const container = await askLimited(header);
      expect(container.querySelector('[data-kind="ratelimit"]')).toBeNull();
      expect(container.querySelector('[data-kind="error"]')?.textContent).toBe(
        'ask: 429 rate limit exceeded: try again in an hour. Built-in commands still work.',
      );
    });
  });

  describe('E9 timeout', () => {
    const IDLE_MS = 15_000;

    function hangingFetch(chunk?: string, asked: string[] = []) {
      const enc = new TextEncoder();
      return vi.fn(async (_url: string, init: RequestInit) => {
        asked.push(JSON.parse(init.body as string).question);
        if (chunk === undefined) return new Promise<Response>(() => undefined);
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(enc.encode(chunk));
            },
          }),
        );
      });
    }

    it('gives the model exactly fifteen seconds of silence', async () => {
      vi.stubGlobal('fetch', hangingFetch());
      const container = await renderShell();
      vi.useFakeTimers();
      await submitQuestion(container, 'slow question');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
      });
      expect(container.querySelector('[data-kind="error"]')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      const error = container.querySelector('[data-kind="error"]');
      expect(error?.querySelector('strong')?.textContent).toBe('ask: timeout');
      expect(error?.textContent).toContain('the model went quiet for 15s.');
    });

    it('keeps the partial answer above the timeout line', async () => {
      vi.stubGlobal('fetch', hangingFetch('Partial answer'));
      const container = await renderShell();
      vi.useFakeTimers();
      await submitQuestion(container, 'slow question');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(IDLE_MS);
      });
      const lines = Array.from(within(container).getByRole('log').children);
      const answer = lines.findIndex((line) => line.textContent?.includes('Partial answer'));
      const error = lines.findIndex((line) => line.getAttribute('data-kind') === 'error');
      expect(answer).toBeGreaterThan(-1);
      expect(error).toBeGreaterThan(answer);
    });

    it('retries the same question from the timeout line', async () => {
      const asked: string[] = [];
      vi.stubGlobal('fetch', hangingFetch(undefined, asked));
      const container = await renderShell();
      vi.useFakeTimers();
      await submitQuestion(container, 'slow question');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(IDLE_MS);
      });
      const retry = within(container).getByRole('button', { name: 'Retry the last question' });
      expect(retry).toHaveTextContent('[ RETRY ]');
      expect(retry).toHaveAttribute('aria-label', 'Retry the last question');
      const user = setupUser();
      await user.click(retry);
      expect(asked).toEqual(['slow question', 'slow question']);
      expect(within(container).getByRole('log')).toHaveAttribute('aria-busy', 'true');
    });

    it('speaks Portuguese', async () => {
      vi.stubGlobal('fetch', hangingFetch());
      const container = await renderShell(SITE_LOCALE.pt);
      vi.useFakeTimers();
      await submitQuestion(container, 'pergunta lenta');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(IDLE_MS);
      });
      const error = container.querySelector('[data-kind="error"]');
      expect(error?.textContent).toContain('o modelo ficou em silêncio por 15s.');
      expect(
        within(container).getByRole('button', { name: 'Tentar de novo a última pergunta' }),
      ).toHaveTextContent('[ TENTAR DE NOVO ]');
    });
  });

  describe('a response with no body', () => {
    it.each([
      [SITE_LOCALE.en, 'no answer came back'],
      [SITE_LOCALE.pt, 'a resposta não chegou'],
    ])('says so in plain words (%s)', async (locale, sentence) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null)),
      );
      const container = await renderShell(locale);
      await submitQuestion(container, 'a question');
      await flushMicrotasks();
      await flushFrames();
      expect(container.textContent).toContain(sentence);
    });
  });

  describe('L5 streaming', () => {
    it('ticks the elapsed time before the first token and hides it from assistive tech', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => new Promise<Response>(() => undefined)),
      );
      const container = await renderShell();
      vi.useFakeTimers();
      await submitQuestion(container, 'slow question');
      expect(within(container).getByText('[ thinking 0.0s ]')).toBeVisible();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1200);
      });
      expect(within(container).getByText('[ thinking 1.2s ]')).toBeVisible();
      expect(loadingLine(container)?.getAttribute('aria-hidden')).toBe('true');
    });

    it('says how to stop while an answer is pending and drops the hint once it settles', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          await gate;
          return streamingResponse(['done']);
        }),
      );
      const container = await renderShell();
      await submitQuestion(container, 'a question');
      expect(
        within(
          within(container).getByRole('button', { name: shellUi[SITE_LOCALE.en].stopLabel }),
        ).getByText('esc'),
      ).toBeVisible();
      release();
      await flushMicrotasks();
      await flushFrames();
      expect(
        within(container).queryByRole('button', { name: shellUi[SITE_LOCALE.en].stopLabel }),
      ).toBeNull();
    });

    it('shows a block caret after the streamed text and removes it when the answer ends', async () => {
      const enc = new TextEncoder();
      let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controllerRef = controller;
          controller.enqueue(enc.encode('Partial'));
        },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body)),
      );
      const container = await renderShell();
      vi.useFakeTimers();
      await submitQuestion(container, 'a question');
      await act(async () => vi.advanceTimersByTimeAsync(32));
      const caret = within(container).getByText('█', { exact: true });
      expect(caret?.textContent).toBe('█');
      expect(caret?.getAttribute('aria-hidden')).toBe('true');
      expect(
        within(
          within(container).getByRole('button', { name: shellUi[SITE_LOCALE.en].stopLabel }),
        ).getByText('esc'),
      ).toBeVisible();
      await act(async () => {
        controllerRef?.close();
      });
      await act(async () => vi.advanceTimersByTimeAsync(32));
      expect(within(container).queryByText('█', { exact: true })).toBeNull();
      expect(within(container).getByRole('log')).toHaveTextContent('Partial');
    });

    it('stops the answer on Escape pressed inside the shell', async () => {
      let signal: AbortSignal | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn((_url, init: RequestInit) => {
          signal = init.signal as AbortSignal;
          return new Promise<Response>(() => undefined);
        }),
      );
      const container = await renderShell();
      await submitQuestion(container, 'a question');
      const user = setupUser();
      await user.click(within(container).getByRole('textbox'));
      await user.keyboard('{Escape}');
      expect(signal?.aborted).toBe(true);
      expect(within(container).getByRole('status').textContent).toContain('stopped before');
    });

    it('ignores Escape pressed outside the shell', async () => {
      let signal: AbortSignal | undefined;
      vi.stubGlobal(
        'fetch',
        vi.fn((_url, init: RequestInit) => {
          signal = init.signal as AbortSignal;
          return new Promise<Response>(() => undefined);
        }),
      );
      const container = await renderShell();
      await submitQuestion(container, 'a question');
      const user = setupUser();
      await user.click(document.body);
      expect(document.body).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(signal?.aborted).toBe(false);
    });
  });
});
