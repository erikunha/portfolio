import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fire, flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { MOTION_BODY_STATE } from '@/lib/motion/motion-change';
import { installMatchMedia } from '@/tests/support/match-media';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const ANSWER = 'Erik tests before he ships. The site runs an evaluation on every prompt change.';
const CARET = '█';
const PART_WAY_MS = 400;
const ALL_TYPED_MS = 8_000;
const FRAME_MS = 20;
const HELD_HEIGHT = 100;
const WHOLE_HEIGHT = 160;
const REQUEST_ID = '3f1c9a2e-7b44-4d0a-9c1e-5a8d2b6f0e71';
const ui = shellUi[SITE_LOCALE.en];

beforeAll(async () => {
  await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

describe('InteractiveShell typed answer', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    installMatchMedia(() => false);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(ANSWER)),
    );
  });

  afterEach(() => {
    mounted?.unmount();
    delete document.body.dataset.motion;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  const shell = () => within(mounted.container);
  const typedLine = () => shell().queryByText(CARET)?.parentElement ?? null;
  const typedLetters = () =>
    (typedLine()?.textContent ?? '').replace(`${ui.aiLabel}: `, '').replace(CARET, '');
  const answerLine = () => shell().getByText(ANSWER, { exact: false, selector: '.shell-line' });

  async function ask(question = 'how do you test?') {
    mounted = await renderShell();
    vi.useFakeTimers();
    await typeCommand(mounted.container, question);
    await submitCommand(mounted.container);
    await flushSettled();
  }

  async function flushSettled() {
    await advance(0);
    await advance(0);
  }

  it('types a received answer letter by letter and ends with the whole line', async () => {
    await ask();
    await advance(PART_WAY_MS);
    const early = typedLetters();
    expect(early.length).toBeGreaterThan(0);
    expect(early.length).toBeLessThan(ANSWER.length);
    expect(ANSWER.startsWith(early)).toBe(true);
    await advance(PART_WAY_MS);
    expect(typedLetters().length).toBeGreaterThan(early.length);
    await advance(ALL_TYPED_MS);
    expect(typedLine()).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('gives assistive tech the whole answer at once while the letters are typed', async () => {
    await ask();
    await advance(PART_WAY_MS);
    expect(typedLine()).toHaveAttribute('aria-hidden', 'true');
    expect(answerLine()).toHaveAttribute('data-held', 'true');
    expect(answerLine().closest('[aria-hidden="true"]')).toBeNull();
    expect(shell().getByRole('log')).toHaveAttribute('aria-busy', 'false');
  });

  it('shows the whole answer when Escape is pressed', async () => {
    await ask();
    await advance(PART_WAY_MS);
    expect(answerLine()).toHaveAttribute('data-held', 'true');
    await act(async () => {
      fire(
        shell().getByRole('textbox'),
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(typedLine()).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer when the next command runs', async () => {
    await ask();
    await advance(PART_WAY_MS);
    expect(answerLine()).toHaveAttribute('data-held', 'true');
    await typeCommand(mounted.container, 'help');
    await submitCommand(mounted.container);
    expect(typedLine()).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer at once with motion off', async () => {
    document.body.dataset.motion = MOTION_BODY_STATE.reduce;
    await ask();
    expect(typedLine()).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer at once in a hidden tab', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await ask();
    await flushMicrotasksSafely();
    expect(typedLine()).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  async function flushMicrotasksSafely() {
    vi.useRealTimers();
    await flushMicrotasks();
  }

  const log = () => shell().getByRole('log', { name: ui.outputLabel });
  const pressEscape = () =>
    act(async () => {
      fire(
        shell().getByRole('textbox'),
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });

  async function askWithReceipt() {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(ANSWER, { headers: { [ui.requestIdHeader]: REQUEST_ID } })),
    );
    await ask();
    const feed = log();
    Object.defineProperty(feed, 'scrollHeight', {
      configurable: true,
      get: () => (typedLine() ? HELD_HEIGHT : WHOLE_HEIGHT),
    });
    Object.defineProperty(feed, 'scrollTop', { configurable: true, writable: true, value: 0 });
    await advance(PART_WAY_MS);
    expect(feed.scrollTop).toBe(HELD_HEIGHT);
    return feed;
  }

  it('keeps the receipt in view when typing ends by itself', async () => {
    const feed = await askWithReceipt();
    await advance(ALL_TYPED_MS);
    expect(typedLine()).toBeNull();
    expect(feed.scrollTop).toBe(WHOLE_HEIGHT);
  });

  it('keeps the receipt in view when Escape reveals the answer', async () => {
    const feed = await askWithReceipt();
    await pressEscape();
    expect(typedLine()).toBeNull();
    expect(feed.scrollTop).toBe(WHOLE_HEIGHT);
  });

  it('reveals a held control when it takes focus and brings it into view', async () => {
    await askWithReceipt();
    const forget = shell().getByRole('button', { name: ui.forget });
    const seen: boolean[] = [];
    forget.scrollIntoView = vi.fn(() => {
      seen.push(forget.closest('[data-held]') === null);
    });
    await act(async () => forget.focus());
    expect(typedLine()).toBeNull();
    expect(seen).toEqual([true]);
  });

  async function askHeld() {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    await ask();
    return async (text: string) => {
      await act(async () => controller?.enqueue(new TextEncoder().encode(text)));
      await advance(FRAME_MS);
    };
  }

  it('keeps every shown letter when MOTION is switched off and on during the answer', async () => {
    const push = await askHeld();
    await push(ANSWER);
    await advance(PART_WAY_MS);
    document.body.dataset.motion = MOTION_BODY_STATE.reduce;
    await push(' One more sentence.');
    expect(typedLetters()).toBe(`${ANSWER} One more sentence.`);
    delete document.body.dataset.motion;
    await push(' And the last one.');
    expect(typedLetters().startsWith(`${ANSWER} One more sentence.`)).toBe(true);
    await advance(ALL_TYPED_MS);
    expect(typedLetters()).toBe(`${ANSWER} One more sentence. And the last one.`);
  });

  it('keeps a text selection inside the typed part while typing goes on', async () => {
    await ask();
    await advance(PART_WAY_MS);
    const walker = document.createTreeWalker(typedLine() as Node, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && !node.textContent?.startsWith('Erik')) node = walker.nextNode();
    const range = document.createRange();
    range.setStart(node as Node, 0);
    range.setEnd(node as Node, 'Erik'.length);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    const early = typedLetters().length;
    await advance(PART_WAY_MS);
    expect(typedLetters().length).toBeGreaterThan(early);
    expect(window.getSelection()?.toString()).toBe('Erik');
  });

  it('draws each new letter as a symbol over the real one and restarts the cursor blink', async () => {
    await ask();
    await advance(PART_WAY_MS);
    const line = typedLine() as HTMLElement;
    const caret = shell().getByText(CARET);
    const inserted: HTMLElement[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records)
        inserted.push(...(record.addedNodes as NodeListOf<HTMLElement>));
    });
    observer.observe(line, { childList: true, subtree: true });
    await advance(PART_WAY_MS);
    observer.disconnect();
    const decoding = inserted.find((node) => node.dataset?.glyph);
    expect(ANSWER).toContain(decoding?.textContent);
    expect(decoding?.textContent).toBeTruthy();
    expect(inserted).toContain(caret);
    expect(line.lastElementChild?.textContent).toBe(CARET);
  });
});
