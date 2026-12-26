import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const QUESTION = 'what are your strengths?';
const ANSWER = 'Erik tests before he ships, and the site runs an evaluation on every change.';
const ui = shellUi[SITE_LOCALE.en];

const CARET = '█';
const EVERY_LETTER_DUE_MS = 60_000;
const failure = new TypeError('drawing is broken');

beforeAll(async () => {
  await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

describe('a typed answer whose drawing fails', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the settled lines and leaves the failure to be reported', async () => {
    let pending: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => {
      pending = draw;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(ANSWER)),
    );
    mounted = await renderShell();
    const log = within(mounted.container).getByRole('log', { name: ui.outputLabel });
    await typeCommand(mounted.container, QUESTION);
    await submitCommand(mounted.container);
    await flushMicrotasks();
    expect(within(log).getByText(CARET)).toBeInTheDocument();
    const due = performance.now() + EVERY_LETTER_DUE_MS;
    vi.spyOn(Math, 'sin').mockImplementation(() => {
      throw failure;
    });

    act(() => {
      expect(() => pending?.(due)).toThrow(failure);
    });

    expect(within(log).queryByText(CARET)).toBeNull();
    expect(log.textContent).toContain(ANSWER);
  });
});
