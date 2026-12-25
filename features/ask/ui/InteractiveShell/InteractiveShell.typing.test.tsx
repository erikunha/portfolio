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
const TYPED = 'shell-typed-answer';
const PART_WAY_MS = 400;
const ALL_TYPED_MS = 8_000;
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
  const typedLetters = () =>
    (shell().queryByTestId(TYPED)?.textContent ?? '')
      .replace(`${ui.aiLabel}: `, '')
      .replace('█', '');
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
    expect(shell().queryByTestId(TYPED)).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('gives assistive tech the whole answer at once while the letters are typed', async () => {
    await ask();
    await advance(PART_WAY_MS);
    expect(shell().getByTestId(TYPED)).toHaveAttribute('aria-hidden', 'true');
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
    expect(shell().queryByTestId(TYPED)).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer when the next command runs', async () => {
    await ask();
    await advance(PART_WAY_MS);
    expect(answerLine()).toHaveAttribute('data-held', 'true');
    await typeCommand(mounted.container, 'help');
    await submitCommand(mounted.container);
    expect(shell().queryByTestId(TYPED)).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer at once with motion off', async () => {
    document.body.dataset.motion = MOTION_BODY_STATE.reduce;
    await ask();
    expect(shell().queryByTestId(TYPED)).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  it('shows the whole answer at once in a hidden tab', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await ask();
    await flushMicrotasksSafely();
    expect(shell().queryByTestId(TYPED)).toBeNull();
    expect(answerLine()).not.toHaveAttribute('data-held');
  });

  async function flushMicrotasksSafely() {
    vi.useRealTimers();
    await flushMicrotasks();
  }
});
