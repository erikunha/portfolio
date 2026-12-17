import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';

vi.mock('@/lib/hooks/use-breakpoint.client', () => ({
  useBreakpoint: () => ({ isMobile: false }),
}));
vi.mock('@/lib/motion/motion', () => ({ readMotion: () => false }));

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const IDLE_MS = 15_000;
const FRAME_MS = 50;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const REQUEST_ID_B = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const REQUEST_ID_A = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const ANSWER_B = 'answerbmark';
const ANSWER_A = 'answeramark';
const QUESTIONS: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'slow question',
  [SITE_LOCALE.pt]: 'pergunta lenta',
};
const LOCALES = [SITE_LOCALE.en, SITE_LOCALE.pt] as const;

type Post = {
  question: string;
  locale: string;
  conversationId: string;
  localeHeader: string | null;
  signal: AbortSignal;
};

beforeAll(async () => {
  await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function answer(text: string, requestId: string): { response: Response; cancelled: () => boolean } {
  let cancelled = false;
  const encoder = new TextEncoder();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(text));
        controller.close();
      },
      cancel() {
        cancelled = true;
      },
    }),
    { status: 200, headers: { 'X-Request-Id': requestId } },
  );
  return { response, cancelled: () => cancelled };
}

function controlledBackend() {
  const posts: Post[] = [];
  const barriers: Array<(response: Response) => void> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Omit<Post, 'localeHeader' | 'signal'>;
      const headers = new Headers(init.headers);
      posts.push({
        ...body,
        localeHeader: headers.get(SITE_LOCALE_HEADER),
        signal: init.signal as AbortSignal,
      });
      return new Promise<Response>((resolve) => barriers.push(resolve));
    }),
  );
  return {
    posts,
    respond: (index: number, response: Response) => barriers[index]?.(response),
    releaseAll: () => {
      for (const resolve of barriers) resolve(new Response(null, { status: 204 }));
    },
  };
}

describe('InteractiveShell retry after a silent model', () => {
  let mounted: MountedClient | undefined;
  let backend: ReturnType<typeof controlledBackend>;

  beforeEach(() => {
    window.sessionStorage.clear();
    backend = controlledBackend();
  });

  afterEach(() => {
    backend.releaseAll();
    vi.useRealTimers();
    mounted?.unmount();
    mounted = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const feed = (container: HTMLElement) => container.querySelector('[role="log"]') as HTMLElement;
  const input = (container: HTMLElement) =>
    container.querySelector('input[name="command"]') as HTMLInputElement;

  async function advance(ms: number) {
    await act(async () => {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms);
      else await new Promise((resolve) => setTimeout(resolve, ms));
    });
  }

  async function flush() {
    if (vi.isFakeTimers()) await advance(0);
    else await flushMicrotasks();
  }

  async function ask(container: HTMLElement, question: string) {
    await typeCommand(container, question);
    await submitCommand(container);
    await flush();
  }

  async function retryAfterTimeout(locale: SiteLocale) {
    mounted = await renderShell(locale);
    const container = mounted.container;
    vi.useFakeTimers();
    await ask(container, QUESTIONS[locale]);
    expect(backend.posts, 'POST A must be sent before the clock moves').toHaveLength(1);
    await advance(IDLE_MS);
    const retry = container.querySelector<HTMLButtonElement>('[data-kind="error"] button');
    expect(retry?.getAttribute('aria-label')).toBe(shellStates[locale].retryLabel);
    await act(async () => retry?.click());
    await flush();
    return container;
  }

  it.each(LOCALES)(
    'sends the same question, locale and conversation twice, shows answer B once and frees the input (%s)',
    async (locale) => {
      const container = await retryAfterTimeout(locale);
      const [first, second] = backend.posts;
      expect(backend.posts).toHaveLength(2);
      for (const post of [first, second]) {
        expect(post?.question).toBe(QUESTIONS[locale]);
        expect(post?.locale).toBe(locale);
        expect(post?.localeHeader).toBe(locale);
        expect(post?.conversationId).toMatch(UUID_V4);
      }
      expect(second?.conversationId).toBe(first?.conversationId);
      expect(first?.signal.aborted, 'the browser cancelled request A').toBe(true);
      expect(second?.signal.aborted).toBe(false);
      expect(feed(container).getAttribute('aria-busy')).toBe('true');

      backend.respond(1, answer(ANSWER_B, REQUEST_ID_B).response);
      await flush();
      await advance(FRAME_MS);
      await flush();

      expect(occurrences(feed(container).textContent ?? '', ANSWER_B)).toBe(1);
      expect(feed(container).getAttribute('aria-busy')).toBe('false');
      expect(input(container).disabled).toBe(false);
      await ask(container, `${QUESTIONS[locale]} again`);
      expect(backend.posts).toHaveLength(3);
      expect(backend.posts[2]?.conversationId).toBe(first?.conversationId);
    },
  );

  it.each(LOCALES)(
    'ignores answer A when it arrives after retry, keeps B once and releases the stream (%s)',
    async (locale) => {
      const container = await retryAfterTimeout(locale);
      backend.respond(1, answer(ANSWER_B, REQUEST_ID_B).response);
      await flush();
      await advance(FRAME_MS);
      const live = container.querySelector('p[role="status"]')?.textContent;

      const late = answer(ANSWER_A, REQUEST_ID_A);
      backend.respond(0, late.response);
      await flush();
      await advance(FRAME_MS);

      expect(late.cancelled(), 'the late body is cancelled, not left to a held reader').toBe(true);
      expect(container.textContent).not.toContain(ANSWER_A);
      expect(container.textContent).not.toContain(REQUEST_ID_A);
      expect(occurrences(feed(container).textContent ?? '', ANSWER_B)).toBe(1);
      expect(container.querySelector('p[role="status"]')?.textContent).toBe(live);
      expect(feed(container).getAttribute('aria-busy')).toBe('false');
    },
  );

  it('ignores answer A when it arrives after stop and a new question', async () => {
    mounted = await renderShell(SITE_LOCALE.en);
    const container = mounted.container;
    await ask(container, 'first question');
    expect(backend.posts).toHaveLength(1);
    await act(async () => {
      input(container).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(feed(container).textContent).toContain(shellUi[SITE_LOCALE.en].stoppedBefore);
    expect(backend.posts[0]?.signal.aborted).toBe(true);

    await ask(container, 'second question');
    backend.respond(1, answer(ANSWER_B, REQUEST_ID_B).response);
    await flush();
    await advance(FRAME_MS);
    await flush();

    const late = answer(ANSWER_A, REQUEST_ID_A);
    backend.respond(0, late.response);
    await flush();
    await advance(FRAME_MS);

    expect(late.cancelled()).toBe(true);
    expect(container.textContent).not.toContain(ANSWER_A);
    expect(occurrences(feed(container).textContent ?? '', ANSWER_B)).toBe(1);
    expect(feed(container).getAttribute('aria-busy')).toBe('false');
  });

  it('leaves no timer, request or reader behind when the shell unmounts before answer A', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mounted = await renderShell(SITE_LOCALE.en);
    vi.useFakeTimers();
    await ask(mounted.container, 'first question');
    const timersWhileWaiting = vi.getTimerCount();
    expect(timersWhileWaiting).toBeGreaterThan(0);
    mounted.unmount();
    mounted = undefined;
    expect(backend.posts[0]?.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    const late = answer(ANSWER_A, REQUEST_ID_A);
    backend.respond(0, late.response);
    await vi.advanceTimersByTimeAsync(FRAME_MS);
    expect(late.cancelled()).toBe(true);
    expect(document.body.textContent).not.toContain(ANSWER_A);
    expect(errors).not.toHaveBeenCalled();
  });
});
