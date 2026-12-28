import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepModuleSizesScript } from './module-sizes';

const WIDTH = 1280;
const ENTRY = 'entry-1';
const SAVED_TOP = 57;
const LATE_CONTENT_MS = 3000;

let resized: () => void = () => undefined;
const disconnect = vi.fn();
let sectionY = 0;
let y = 0;

function setScroll(to: number) {
  y = to;
  vi.stubGlobal('scrollY', to);
}

function pendingContent() {
  const template = document.createElement('template');
  template.id = 'B:1';
  document.body.append(template);
  return template;
}

function returnToThePage() {
  new Function(keepModuleSizesScript())();
  document.dispatchEvent(new Event('DOMContentLoaded'));
  window.dispatchEvent(new Event('load'));
  vi.advanceTimersByTime(0);
}

const topOnScreen = () => sectionY - y;

describe('a restored position while streamed content is still on its way', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    disconnect.mockClear();
    resized = () => undefined;
    sectionY = 6621;
    vi.stubGlobal('innerWidth', WIDTH);
    vi.stubGlobal('navigation', { currentEntry: { key: ENTRY } });
    setScroll(0);
    vi.stubGlobal('scrollTo', ({ top }: ScrollToOptions) => setScroll(top ?? 0));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {
          return undefined;
        }
        disconnect = disconnect;
      },
    );
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'back_forward' } as never]);
    document.body.innerHTML = '<section id="sec-git-log"></section>';
    vi.spyOn(
      document.getElementById('sec-git-log') as HTMLElement,
      'getBoundingClientRect',
    ).mockImplementation(() => ({ top: topOnScreen() }) as DOMRect);
    history.scrollRestoration = 'auto';
    sessionStorage.setItem(
      `erik.module-sizes:${WIDTH}/ ${ENTRY}`,
      JSON.stringify(['sec-git-log', SAVED_TOP, 6557]),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sessionStorage.clear();
    document.body.replaceChildren();
  });

  it('hands the page back at once when all of it is there', () => {
    returnToThePage();

    expect(topOnScreen()).toBe(SAVED_TOP);
    expect(history.scrollRestoration).toBe('auto');
  });

  it('puts the reader back when the content that replaces a placeholder is shorter', () => {
    const template = pendingContent();
    returnToThePage();
    expect(history.scrollRestoration).toBe('manual');

    template.remove();
    sectionY -= 7;
    resized();

    expect(topOnScreen()).toBe(SAVED_TOP);
    expect(history.scrollRestoration).toBe('auto');
    expect(disconnect).toHaveBeenCalled();
  });

  it('keeps watching until the last placeholder is replaced', () => {
    const first = pendingContent();
    const last = pendingContent();
    returnToThePage();

    first.remove();
    sectionY -= 7;
    resized();
    expect(history.scrollRestoration).toBe('manual');
    last.remove();
    sectionY -= 20;
    resized();

    expect(topOnScreen()).toBe(SAVED_TOP);
    expect(history.scrollRestoration).toBe('auto');
  });

  it('leaves a reader who dragged the scroll bar where they went', () => {
    pendingContent();
    returnToThePage();
    setScroll(y + 300);
    const kept = y;

    sectionY -= 7;
    resized();

    expect(y).toBe(kept);
    expect(history.scrollRestoration).toBe('auto');
  });

  it('leaves a reader who used the wheel where they are', () => {
    pendingContent();
    returnToThePage();
    window.dispatchEvent(new Event('wheel'));
    const kept = y;

    sectionY -= 7;
    resized();

    expect(y).toBe(kept);
    expect(disconnect).toHaveBeenCalled();
  });

  it('stops after three seconds when the content never comes', () => {
    pendingContent();
    returnToThePage();

    vi.advanceTimersByTime(LATE_CONTENT_MS);
    const kept = y;
    sectionY -= 7;
    resized();

    expect(y).toBe(kept);
    expect(history.scrollRestoration).toBe('auto');
  });
});
