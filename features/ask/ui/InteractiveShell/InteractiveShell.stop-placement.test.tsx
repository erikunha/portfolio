import '@/__tests__/helpers/InteractiveShell.setup';
import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fire, flushFrames, flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { askQuestion, renderShell as mountShell } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';

const ui = shellUi[SITE_LOCALE.en];
const STATUS_TOO_MANY_REQUESTS = 429;
const STATUS_SERVER_ERROR = 500;

function streamOf(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let index = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) controller.enqueue(encoder.encode(chunks[index++]));
        else controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
}

function openStream(): { response: Response; finish: () => void } {
  const encoder = new TextEncoder();
  let close: () => void = () => undefined;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('Partial answer'));
        close = () => controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
  return { response, finish: () => close() };
}

describe('the shell stop control lives in the answer area', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderShell(): Promise<HTMLElement> {
    mounted = await mountShell();
    return mounted.container;
  }

  function input(container: HTMLElement): HTMLInputElement {
    return within(container).getByRole<HTMLInputElement>('textbox', { name: ui.inputLabel });
  }

  function stopControl(container: HTMLElement): HTMLButtonElement | null {
    return container.querySelector<HTMLButtonElement>(`button[aria-label="${ui.stopLabel}"]`);
  }

  async function ask(container: HTMLElement, question: string): Promise<void> {
    input(container);
    await askQuestion(container, question, 0);
  }

  function expectInAnswerAreaAfter(
    container: HTMLElement,
    lineSelector: string,
  ): HTMLButtonElement {
    const stop = within(container).getByRole<HTMLButtonElement>('button', { name: ui.stopLabel });
    expect(stop, 'the stop control is shown while the answer is busy').not.toBeNull();
    const log = within(container).getByRole('log', { name: ui.outputLabel });
    expect(stop?.closest('.shell-feed-wrap'), 'the stop control shares the log panel').toBe(
      log?.closest('.shell-feed-wrap'),
    );
    expect(
      stop?.closest('[role="log"]'),
      'the stop control stays out of the live region',
    ).toBeNull();
    expect(stop?.closest('.shell-form'), 'the stop control is not in the input row').toBeNull();
    expect(stop?.closest('[aria-hidden="true"]'), 'it stays in the accessibility tree').toBeNull();
    expect(stop?.classList.contains('shell-stop-pill')).toBe(true);
    const line = log?.querySelector(lineSelector);
    expect(line, `${lineSelector} is rendered`).not.toBeNull();
    expect(
      (line?.compareDocumentPosition(stop as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
      'the stop control follows the line it controls',
    ).toBeTruthy();
    return stop;
  }

  it('is absent while the shell is idle', async () => {
    const container = await renderShell();
    expect(stopControl(container)).toBeNull();
  });

  it('shows in the answer area after the thinking line before the first token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const container = await renderShell();
    await ask(container, 'question in flight');
    expectInAnswerAreaAfter(container, '[data-testid="shell-line-loading"]');
  });

  it('shows in the answer area after the streaming line and leaves when the answer completes', async () => {
    const stream = openStream();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => stream.response),
    );
    const container = await renderShell();
    await ask(container, 'stream a response');
    await flushFrames();
    expectInAnswerAreaAfter(container, '.shell-line-output');
    await act(async () => {
      stream.finish();
    });
    await flushMicrotasks();
    await flushFrames();
    expect(
      within(container).getByRole('log', { name: ui.outputLabel })?.getAttribute('aria-busy'),
    ).toBe('false');
    expect(stopControl(container)).toBeNull();
  });

  it('leaves after a stop and returns focus to the input', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const container = await renderShell();
    await ask(container, 'question to stop');
    const stop = expectInAnswerAreaAfter(container, '[data-testid="shell-line-loading"]');
    await act(async () => {
      act(() => stop.focus());
      stop.click();
    });
    expect(stopControl(container)).toBeNull();
    expect(document.activeElement).toBe(input(container));
  });

  it('leaves after Escape stops the answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const container = await renderShell();
    await ask(container, 'question to escape');
    expect(stopControl(container)).not.toBeNull();
    await act(async () => {
      fire(input(container), new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(stopControl(container)).toBeNull();
  });

  it.each([STATUS_TOO_MANY_REQUESTS, STATUS_SERVER_ERROR])(
    'leaves after a %i error',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ error: 'failed' }, { status })),
      );
      const container = await renderShell();
      await ask(container, 'question that fails');
      await flushMicrotasks();
      expect(container.querySelector('[data-kind="error"]')).not.toBeNull();
      expect(stopControl(container)).toBeNull();
    },
  );

  it('leaves after a complete answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamOf(['A whole answer.'])),
    );
    const container = await renderShell();
    await ask(container, 'question answered');
    await flushMicrotasks();
    await flushFrames();
    await flushFrames();
    expect(within(container).getByRole('log', { name: ui.outputLabel })?.textContent).toContain(
      'A whole answer.',
    );
    expect(stopControl(container)).toBeNull();
  });
});
