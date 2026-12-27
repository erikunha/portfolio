import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, vi } from 'vitest';
import { accessibleText, heldStream } from '@/__tests__/helpers/accessibility-tree';
import { streamingResponse, submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { it, settleTestBodies } from '@/__tests__/helpers/settled-it';
import { askQuestion, renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { REQUEST_ID_HEADER, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';

const QUESTION = 'what have you built?';
const PARTIAL = 'partialmark so far';
const ANSWER = 'a whole answer';
const FAILURE = 'the answer was interrupted';
const CUT_NOTICE = '[answer truncated: ask a narrower question]';
const FIRST_ID = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const THIRD_ID = '5c2e8d10-93af-4b7a-b1d4-6e0f2a7c9d31';
const SECOND_ID = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];

describe('what each path of the shell shows and announces', () => {
  let mounted: MountedClient | undefined;

  afterEach(async () => {
    await settleTestBodies();
    mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function open(locale: SiteLocale = SITE_LOCALE.en): Promise<HTMLElement> {
    mounted = await renderShell(locale);
    return mounted.container;
  }

  function seen(container: HTMLElement) {
    const view = within(container);
    const log = view.getByRole('log');
    return {
      log,
      read: () => accessibleText(log),
      spoken: () => view.getByRole('status').textContent,
      field: () => view.getByRole<HTMLInputElement>('textbox').value,
      stop: () => view.queryByRole('button', { name: ui.stopLabel }),
      receipts: () => view.queryAllByRole('group', { name: ui.receiptLabel }),
    };
  }

  async function ask(container: HTMLElement, question = QUESTION) {
    await submitQuestion(container, question);
    await flushMicrotasks();
    await flushMicrotasks();
  }

  it('says the model went quiet and offers a retry when no text ever arrived', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    const container = await open();
    vi.useFakeTimers();
    await submitQuestion(container, QUESTION);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs);
    });
    const shell = seen(container);

    const sentence = 'the model went quiet for 15s.';
    expect(shell.read()).toContain(`ask: timeout ${sentence}`);
    expect(shell.read()).not.toContain(ui.aiLabel);
    expect(shell.read()).not.toContain(ui.empty);
    expect(within(shell.log).getByRole('button', { name: states.retryLabel })).toBeVisible();
    expect(shell.spoken()).toBe(ui.thinking);
    expect(shell.log).toHaveAttribute('aria-busy', 'false');
    expect(shell.stop()).toBeNull();
    expect(shell.field()).toBe(QUESTION);
  });

  it('keeps a cut answer, announces why and hands the question back', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamingResponse([PARTIAL, `${STREAM_ERR_SENTINEL}${FAILURE}`])),
    );
    const container = await open();
    await ask(container);
    const shell = seen(container);

    expect(shell.read()).toContain(`${ui.aiLabel}: ${PARTIAL}${ui.errorPrefix} ${FAILURE}`);
    expect(shell.spoken()).toBe(ui.started);
    expect(shell.field()).toBe(QUESTION);
    expect(shell.log).toHaveAttribute('aria-busy', 'false');
    expect(shell.stop()).toBeNull();
  });

  it('shows the cut notice inside the answer and announces it as complete', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamingResponse([ANSWER, `\n\n${CUT_NOTICE}`])),
    );
    const container = await open();
    await ask(container);
    const shell = seen(container);

    expect(shell.read()).toContain(`${ui.aiLabel}: ${ANSWER}\n\n${CUT_NOTICE}`);
    expect(shell.read()).not.toContain(ui.errorPrefix);
    expect(shell.spoken()).toBe(ui.complete);
    expect(shell.field()).toBe('');
  });

  it('says no answer came back when a success has no body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 200 })),
    );
    const container = await open();
    await ask(container);
    const shell = seen(container);

    expect(shell.read()).toContain(`${ui.errorPrefix} ${ui.bodyUnavailable}`);
    expect(shell.spoken()).toBe(ui.thinking);
    expect(shell.field()).toBe(QUESTION);
    expect(shell.log).toHaveAttribute('aria-busy', 'false');
    expect(shell.stop()).toBeNull();
  });

  it('starts a new conversation after clear, and the earlier request stays erasable', async () => {
    const ids = [FIRST_ID, SECOND_ID];
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)).conversationId);
        return new Response(ANSWER, { headers: { [REQUEST_ID_HEADER]: ids.shift() ?? '' } });
      }),
    );
    const container = await open();
    await askQuestion(container, QUESTION, 2);
    const shell = seen(container);
    expect(shell.receipts()).toHaveLength(1);
    expect(shell.read()).toContain(ANSWER);

    await askQuestion(container, 'clear');
    expect(shell.read()).not.toContain(ANSWER);
    expect(shell.receipts()).toHaveLength(0);
    expect(shell.spoken()).toBe(ui.cleared);

    await askQuestion(container, 'and then?', 2);
    expect(shell.receipts()).toHaveLength(1);
    const [receipt] = shell.receipts();
    expect(receipt).toHaveTextContent(ui.receiptQuestionsOne);
    expect(receipt).toHaveTextContent(SECOND_ID);
    const [before, after] = sent;
    expect(after).not.toBe(before);

    await askQuestion(container, 'privacy', 2);
    expect(shell.read()).toContain(FIRST_ID);
  });

  it('sends every question of one screen under one conversation, until it is forgotten', async () => {
    const ids = [FIRST_ID, SECOND_ID, THIRD_ID];
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/forget')) return Response.json({ ok: true });
        sent.push(JSON.parse(String(init.body)).conversationId);
        return new Response(ANSWER, { headers: { [REQUEST_ID_HEADER]: ids.shift() ?? '' } });
      }),
    );
    const container = await open();
    await askQuestion(container, QUESTION, 2);
    await askQuestion(container, 'and then?', 2);

    await askQuestion(container, 'privacy forget', 2);
    await askQuestion(container, 'and now?', 2);

    const [first, second, third] = sent;
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('drops the request and the transcript on a language switch and starts a new conversation', async () => {
    const stream = heldStream();
    const sent: { conversationId: string; signal: AbortSignal | null | undefined }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const { conversationId } = JSON.parse(String(init.body));
        sent.push({ conversationId, signal: init.signal });
        return new Response(sent.length === 1 ? stream.body : ANSWER);
      }),
    );
    const errors = vi.spyOn(console, 'error');
    const english = await open();
    await typeCommand(english, QUESTION);
    await submitCommand(english);
    await stream.push(PARTIAL);

    mounted?.unmount();
    mounted = undefined;
    expect(sent[0]?.signal?.aborted).toBe(true);
    await flushMicrotasks();

    const portuguese = await open(SITE_LOCALE.pt);
    const log = within(portuguese).getByRole('log', { name: shellUi[SITE_LOCALE.pt].outputLabel });
    expect(log).not.toHaveTextContent(PARTIAL);
    await askQuestion(portuguese, 'e depois?', 2);

    const [before, after] = sent;
    expect(after?.conversationId).not.toBe(before?.conversationId);
    expect(window.sessionStorage.getItem('ask-conversation')).toContain(after?.conversationId);
    expect(errors).not.toHaveBeenCalled();
  });
});
