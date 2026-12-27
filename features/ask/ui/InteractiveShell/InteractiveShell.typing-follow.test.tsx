import { within } from '@testing-library/react';
import { Activity, act, Profiler } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fire, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { installMatchMedia } from '@/tests/support/match-media';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const ANSWER = 'Erik tests before he ships. The site runs an evaluation on every prompt change.';
const SECOND_ANSWER =
  'Guardrails screen every prompt. A second model judges the answer after that.';
const CARET = '█';
const PART_WAY_MS = 400;
const ALL_TYPED_MS = 8_000;
const FRAME_MS = 20;
const VIEW_PX = 100;
const TALL_VIEW_PX = 140;
const START_PX = 300;
const DRAG_PX = 8;
const ZOOM_ERROR_PX = 1;
const BEYOND_ZOOM_ERROR_PX = 2;
const GROWTH_PX = 60;
const ui = shellUi[SITE_LOCALE.en];

type Mode = 'visible' | 'hidden';

let loaded: typeof import('./InteractiveShell.client');

beforeAll(async () => {
  [loaded] = await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

describe('InteractiveShell typed answer that is followed, hidden or asked again', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    installMatchMedia(() => false);
  });

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  const shell = () => within(mounted.container);
  const log = () => shell().getByRole('log', { name: ui.outputLabel });
  const typedLine = () => shell().queryByText(CARET)?.parentElement ?? null;
  const typedLetters = () =>
    (typedLine()?.textContent ?? '').replace(`${ui.aiLabel}: `, '').replace(CARET, '');

  const tree = (mode: Mode) => (
    <Activity mode={mode}>
      <loaded.InteractiveShell
        locale={SITE_LOCALE.en}
        ui={ui}
        chrome={shellChrome[SITE_LOCALE.en]}
      />
    </Activity>
  );
  const show = (mode: Mode) => act(async () => mounted.root.render(tree(mode)));

  async function hideAndShow() {
    await show('hidden');
    await show('visible');
    await advance(FRAME_MS);
  }

  async function mount() {
    mounted = await mountClient(tree('visible'));
    vi.useFakeTimers();
  }

  async function ask(answer: BodyInit) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(answer)),
    );
    await typeCommand(mounted.container, 'how do you test?');
    await submitCommand(mounted.container);
    await advance(0);
    await advance(0);
  }

  function openStream() {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    const push = async (text: string) => {
      await act(async () => controller?.enqueue(new TextEncoder().encode(text)));
      await advance(FRAME_MS);
    };
    return { body, push };
  }

  function measureFeed() {
    const size = { content: START_PX, view: VIEW_PX };
    const feed = log();
    let top = 0;
    const end = () => size.content - size.view;
    Object.defineProperties(feed, {
      scrollHeight: { configurable: true, get: () => size.content },
      clientHeight: { configurable: true, get: () => size.view },
      scrollTop: {
        configurable: true,
        get: () => Math.min(top, end()),
        set: (next: number) => {
          top = Math.max(0, Math.min(next, end()));
        },
      },
    });
    const scrolled = () => fire(feed, new Event('scroll'));
    const scrollBy = (px: number) => {
      feed.scrollTop += px;
      scrolled();
    };
    return { feed, size, end, scrolled, scrollBy };
  }

  async function followedAnswer() {
    await mount();
    const { body, push } = openStream();
    await ask(body);
    const measured = measureFeed();
    await push('Erik tests before he ships. ');
    await advance(PART_WAY_MS);
    expect(measured.feed.scrollTop).toBe(measured.end());
    const grow = async () => {
      measured.size.content += GROWTH_PX;
      await push('One more sentence about the evaluations. ');
      await advance(PART_WAY_MS);
    };
    return { ...measured, grow };
  }

  it('is at its end in the same commit that shows the typed answer, so nothing moves after it', async () => {
    const commits: { typing: boolean; top: number }[] = [];
    let watched: HTMLElement | null = null;
    const record = () => {
      if (watched) commits.push({ typing: typedLine() !== null, top: watched.scrollTop });
    };
    mounted = await mountClient(
      <Profiler id="shell" onRender={record}>
        {tree('visible')}
      </Profiler>,
    );
    vi.useFakeTimers();
    await ask(ANSWER);
    const { feed, size, end } = measureFeed();
    Object.defineProperty(size, 'content', {
      get: () => (typedLine() === null ? START_PX : VIEW_PX),
    });
    watched = feed;

    await advance(ALL_TYPED_MS);

    const shown = commits.find((commit) => !commit.typing);
    expect(shown?.top).toBe(end());
  });

  it('stays where a slow drag up leaves it while letters are typed', async () => {
    const { feed, scrollBy, grow } = await followedAnswer();
    const start = feed.scrollTop;
    scrollBy(-DRAG_PX);
    await grow();
    scrollBy(-DRAG_PX);
    await grow();
    expect(feed.scrollTop).toBe(start - 2 * DRAG_PX);
  });

  it('follows again once the person scrolls back to the end', async () => {
    const { feed, end, scrollBy, grow } = await followedAnswer();
    scrollBy(-DRAG_PX);
    await grow();
    scrollBy(end() - feed.scrollTop);
    await grow();
    expect(feed.scrollTop).toBe(end());
  });

  it.each([BEYOND_ZOOM_ERROR_PX, DRAG_PX - 1])(
    'stays where a return down stops %i px above the end',
    async (short) => {
      const { feed, end, scrollBy, grow } = await followedAnswer();
      scrollBy(-DRAG_PX);
      scrollBy(DRAG_PX - short);
      const left = end() - short;
      await grow();
      expect(feed.scrollTop).toBe(left);
    },
  );

  it('follows again after a return that a fractional zoom leaves one pixel short', async () => {
    const { feed, end, scrollBy, grow } = await followedAnswer();
    scrollBy(-DRAG_PX);
    scrollBy(DRAG_PX - ZOOM_ERROR_PX);
    await grow();
    expect(feed.scrollTop).toBe(end());
  });

  it('keeps following through a scroll down that lands while the end has moved away', async () => {
    const { feed, size, end, scrollBy, grow } = await followedAnswer();
    size.content += GROWTH_PX;
    scrollBy(DRAG_PX);
    await grow();
    expect(feed.scrollTop).toBe(end());
  });

  it('keeps following when a taller feed moves the scroll position up', async () => {
    const { feed, size, end, scrolled, grow } = await followedAnswer();
    size.view = TALL_VIEW_PX;
    scrolled();
    await grow();
    expect(feed.scrollTop).toBe(end());
  });

  it('keeps following when the answer grows before the scroll of the code is reported', async () => {
    const { feed, size, end, scrolled, grow } = await followedAnswer();
    size.content += GROWTH_PX;
    scrolled();
    await grow();
    expect(feed.scrollTop).toBe(end());
  });

  it('holds a drag up when the answer grows before the scroll of the code is reported', async () => {
    const { feed, size, scrollBy, grow } = await followedAnswer();
    const left = feed.scrollTop - DRAG_PX;
    size.content += GROWTH_PX;
    scrollBy(-DRAG_PX);
    await grow();
    expect(feed.scrollTop).toBe(left);
  });

  it('shows the whole answer after the shell is hidden and shown again', async () => {
    await mount();
    await ask(ANSWER);
    await advance(PART_WAY_MS);
    expect(typedLine()).not.toBeNull();
    await show('hidden');
    const frames = vi.spyOn(window, 'requestAnimationFrame');
    await advance(PART_WAY_MS);
    expect(frames).not.toHaveBeenCalled();
    frames.mockRestore();
    await show('visible');
    await advance(FRAME_MS);
    expect(typedLine()).toBeNull();
    expect(
      shell().getByText(ANSWER, { exact: false, selector: '.shell-line' }),
    ).not.toHaveAttribute('data-held');
  });

  it('keeps the partial answer and takes a new command when hidden while it streams', async () => {
    await mount();
    const { body, push } = openStream();
    await ask(body);
    await push(ANSWER);
    await hideAndShow();
    expect(typedLine()).toBeNull();
    expect(
      shell().getByText(ANSWER, { exact: false, selector: '.shell-line' }),
    ).not.toHaveAttribute('data-held');
    expect(log()).toHaveTextContent(ui.stoppedPartial);
    expect(shell().queryByRole('button', { name: ui.stopLabel })).toBeNull();
    expect(log()).toHaveAttribute('aria-busy', 'false');
    await ask(SECOND_ANSWER);
    await advance(ALL_TYPED_MS);
    expect(
      shell().getByText(SECOND_ANSWER, { exact: false, selector: '.shell-line' }),
    ).toBeInTheDocument();
  });

  it('types a second answer from its first letter', async () => {
    await mount();
    await ask(ANSWER);
    await advance(ALL_TYPED_MS);
    expect(typedLine()).toBeNull();
    await ask(SECOND_ANSWER);
    await advance(PART_WAY_MS);
    const early = typedLetters();
    expect(early.length).toBeGreaterThan(0);
    expect(early.length).toBeLessThan(SECOND_ANSWER.length);
    expect(SECOND_ANSWER.startsWith(early)).toBe(true);
  });
});
