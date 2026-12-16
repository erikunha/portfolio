import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { askQuestion, renderShell } from '@/__tests__/helpers/shell';
import { fillShellState, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';

vi.mock('@/lib/hooks/use-breakpoint.client', () => ({
  useBreakpoint: () => ({ isMobile: false }),
}));
vi.mock('@/lib/motion/motion', () => ({ readMotion: () => false }));

const REQUEST_ID_A = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const REQUEST_ID_B = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const REQUEST_ID_C = '3c1f0a58-9d2e-4b7a-8c61-5e7d2f9b4a10';
const FORGET_URL = '/api/log/forget';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const STATUS_TOO_MANY = 429;
const FALLBACK_WAIT_MS = 60_000;
const STATUS_UNAVAILABLE = 503;
const FALLBACK_WAIT_MINUTES = '1';
const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];

type AskBody = { question?: string; conversationId?: string };
type ForgetReply = { status: number; headers?: Record<string, string> };

function stubBackend(forgetReplies: ForgetReply[]) {
  const askBodies: AskBody[] = [];
  const forgetBodies: Record<string, unknown>[] = [];
  const requestIds = [REQUEST_ID_A, REQUEST_ID_B, REQUEST_ID_C];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (url === FORGET_URL) {
        forgetBodies.push(body);
        const reply = forgetReplies.shift() ?? { status: 200 };
        return Response.json({ ok: reply.status === 200 }, reply);
      }
      askBodies.push(body);
      return new Response('An answer.', {
        status: 200,
        headers: { 'X-Request-Id': requestIds[askBodies.length - 1] ?? REQUEST_ID_C },
      });
    }),
  );
  return { askBodies, forgetBodies };
}

function receipt(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-testid="shell-receipt"]');
}

function named(container: HTMLElement, name: string): HTMLButtonElement {
  const scope = receipt(container);
  if (!scope) throw new Error('no receipt');
  return within(scope).getByRole<HTMLButtonElement>('button', { name });
}

async function click(button: HTMLElement) {
  await act(async () => {
    button.click();
  });
  for (let pass = 0; pass < 2; pass += 1) {
    if (vi.isFakeTimers()) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    } else await flushMicrotasks();
  }
}

const SECONDARY = '[data-testid="shell-receipt-secondary"]';

function secondary(container: HTMLElement): HTMLButtonElement {
  const button = receipt(container)?.querySelector<HTMLButtonElement>(SECONDARY);
  if (!button) throw new Error('no secondary receipt button');
  return button;
}

function secondaryLabel(container: HTMLElement): string | undefined {
  return receipt(container)
    ?.querySelector(SECONDARY)
    ?.querySelector('[data-current]')
    ?.textContent?.trim();
}

describe('forgetting a conversation after a refused or failed delete', () => {
  let mounted: MountedClient | undefined;

  beforeEach(() => {
    vi.resetModules();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    mounted?.unmount();
    mounted = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function twoAnswers(container: HTMLElement, askBodies: AskBody[]) {
    await askQuestion(container, 'first question', 2);
    await askQuestion(container, 'second question', 2);
    const [first, second] = askBodies;
    expect(first?.conversationId).toMatch(UUID_V4);
    expect(second?.conversationId).toBe(first?.conversationId);
    return first?.conversationId as string;
  }

  async function failFirstForget(container: HTMLElement, forgetBodies: unknown[]) {
    await click(named(container, ui.forget));
    await click(named(container, ui.forgetConfirm));
    expect(forgetBodies).toEqual([{ requestId: REQUEST_ID_B }]);
    expect(receipt(container)?.querySelector('[role="alert"]')?.textContent).toBe(
      ui.forgetUnavailable,
    );
    expect(secondaryLabel(container)).toBe(ui.forgetRetry);
    expect(container.textContent).not.toContain(ui.conversationForgotten);
  }

  it('keeps the receipt after a 503, retries the same answer, and the next question starts a new conversation', async () => {
    const { askBodies, forgetBodies } = stubBackend([{ status: STATUS_UNAVAILABLE }]);
    mounted = await renderShell();
    const container = mounted.container;
    const conversationId = await twoAnswers(container, askBodies);
    await failFirstForget(container, forgetBodies);

    await click(secondary(container));
    expect(forgetBodies).toEqual([{ requestId: REQUEST_ID_B }, { requestId: REQUEST_ID_B }]);
    expect(receipt(container)).toBeNull();
    expect(container.textContent).toContain(ui.conversationForgotten);

    await askQuestion(container, 'third question', 2);
    const next = askBodies[2]?.conversationId;
    expect(next).toMatch(UUID_V4);
    expect(next).not.toBe(conversationId);
    expect(receipt(container)?.textContent).toContain(ui.receiptQuestionsOne);
  });

  it('keeps the conversation id after a 503 until a later delete is confirmed', async () => {
    const { askBodies, forgetBodies } = stubBackend([{ status: STATUS_UNAVAILABLE }]);
    mounted = await renderShell();
    const container = mounted.container;
    const conversationId = await twoAnswers(container, askBodies);
    await failFirstForget(container, forgetBodies);

    await askQuestion(container, 'third question', 2);
    expect(askBodies[2]?.conversationId, 'a failed delete keeps the conversation').toBe(
      conversationId,
    );
    expect(receipt(container)?.textContent).toContain(
      fillShellState(ui.receiptQuestionsMany, { count: '3' }),
    );

    await click(named(container, ui.forget));
    await click(named(container, ui.forgetConfirm));
    expect(forgetBodies).toEqual([{ requestId: REQUEST_ID_B }, { requestId: REQUEST_ID_C }]);
    expect(receipt(container)).toBeNull();

    await askQuestion(container, 'fourth question', 2);
    const next = askBodies[3]?.conversationId;
    expect(next).toMatch(UUID_V4);
    expect(next).not.toBe(conversationId);
  });

  it('answers a 429 with no wait to announce by holding the conversation and the wait, not by reporting a delete', async () => {
    const { askBodies, forgetBodies } = stubBackend([{ status: STATUS_TOO_MANY }]);
    mounted = await renderShell();
    const container = mounted.container;
    await twoAnswers(container, askBodies);
    vi.useFakeTimers();

    await click(named(container, ui.forget));
    await click(named(container, ui.forgetConfirm));
    expect(forgetBodies).toEqual([{ requestId: REQUEST_ID_B }]);
    expect(receipt(container)?.getAttribute('data-state')).toBe('waiting');
    expect(receipt(container)?.textContent).toContain(
      fillShellState(ui.forgetWaitNotice, {
        left: `${FALLBACK_WAIT_MINUTES} ${states.minutesUnit}`,
      }),
    );
    expect(receipt(container)?.textContent).toContain(ui.forgetWaitHint);
    expect(container.textContent).not.toContain(ui.conversationForgotten);
    expect(secondaryLabel(container)).toBe(
      fillShellState(ui.forgetWait, { left: `${FALLBACK_WAIT_MINUTES} ${states.minutesUnit}` }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FALLBACK_WAIT_MS);
    });
    expect(receipt(container)?.getAttribute('data-state')).toBe('idle');
    expect(askBodies).toHaveLength(2);
  });
});
