import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import type { MountedClient } from '@/__tests__/helpers/render';
import { settleTestBodies } from '@/__tests__/helpers/settled-it';
import { renderShell as mountShell } from '@/__tests__/helpers/shell';
import { MOBILE_QUERY } from '@/lib/dom/media-queries';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { installMatchMedia } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';

vi.mock('@/features/ask/ui/InteractiveShell/shell-answers.client', async () => {
  const { shellResponses } = await import('@/content/shell-commands');
  return {
    loadShellAnswers: (locale: keyof typeof shellResponses) =>
      Promise.resolve(shellResponses[locale]),
    prefetchShellAnswers: () => undefined,
  };
});

const mobileViewport = { value: false };
beforeEach(() => {
  mobileViewport.value = false;
  installMatchMedia((query) => query === MOBILE_QUERY && mobileViewport.value);
  const prior = localStorage.getItem(MOTION_STORAGE_KEY);
  localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
  return () => {
    if (prior === null) localStorage.removeItem(MOTION_STORAGE_KEY);
    else localStorage.setItem(MOTION_STORAGE_KEY, prior);
  };
});

const MODULE_WARMUP_TIMEOUT_MS = 30_000;

beforeAll(async () => {
  await Promise.all([
    import('@/features/ask/ui/InteractiveShell/InteractiveShell.client'),
    import('react-dom/client'),
  ]);
}, MODULE_WARMUP_TIMEOUT_MS);

function streamingResponse(chunks: string[]): Response {
  const enc = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(enc.encode(chunks[i++]));
      } else {
        controller.close();
      }
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function submitQuestion(container: HTMLElement, question: string): Promise<void> {
  const input = within(container).getByRole('textbox', { name: /shell command|comando do shell/ });
  if (vi.isFakeTimers()) vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  const user = setupUser();
  await user.clear(input);
  await user.type(input, question);
  await user.keyboard('{Enter}');
  if (vi.isFakeTimers()) await act(async () => vi.advanceTimersByTimeAsync(0));
}

function shellInput(container: HTMLElement): HTMLInputElement {
  return within(container).getByRole<HTMLInputElement>('textbox', { name: 'shell command' });
}

function stopButton(container: HTMLElement): HTMLButtonElement {
  return buttonNamed(container, 'Stop answer');
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement {
  return within(container).getByRole<HTMLButtonElement>('button', { name });
}

const currentLabel = (button: HTMLButtonElement) =>
  button.querySelector('[data-current]')?.textContent;

const CAP_TEST_TIMEOUT_MS = 30_000;
export function setup() {
  let mounted: MountedClient | undefined;
  function unmount() {
    mounted?.unmount();
    mounted = undefined;
  }

  afterEach(async () => {
    await settleTestBodies();
    unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function renderShell() {
    mounted = await mountShell();
    return mounted.container;
  }
  return { renderShell, unmount };
}
export {
  buttonNamed,
  CAP_TEST_TIMEOUT_MS,
  currentLabel,
  mobileViewport,
  shellInput,
  stopButton,
  streamingResponse,
  submitQuestion,
};
