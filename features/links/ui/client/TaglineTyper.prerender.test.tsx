import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION_CHANGE_EVENT } from '@/lib/motion/motion-change';
import { installMatchMedia } from '@/tests/support/match-media';
import { TaglineTyper } from './TaglineTyper.client';

const PHRASES = ['Senior Software Engineer, AI Engineer', 'AI Engineering na prática'];
const MOTION_KEY = 'erik.motion';
const FIRST_STEPS_MS = 210;
const TYPED_PREFIX = 'Seni';
const PRERENDERING_CHANGE = 'prerenderingchange';

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

function activate() {
  act(() => {
    setPrerendering(false);
    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
  });
}

describe('TaglineTyper while the page is prerendered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem(MOTION_KEY, 'on');
    installMatchMedia(true);
    setPrerendering(true);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'prerendering');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the first phrase until activation, then types', () => {
    const { container } = render(<TaglineTyper phrases={PHRASES} />);
    const visible = container.querySelector('[aria-hidden="true"]');

    vi.advanceTimersByTime(FIRST_STEPS_MS);
    expect(visible?.textContent, 'no character is typed while unseen').toBe(PHRASES[0]);
    expect(vi.getTimerCount(), 'no typing timer is armed while unseen').toBe(0);

    activate();
    vi.advanceTimersByTime(FIRST_STEPS_MS);
    expect(visible?.textContent).toBe(TYPED_PREFIX);
  });

  it('does not start typing when MOTION is switched on before activation', () => {
    localStorage.setItem(MOTION_KEY, 'off');
    const { container } = render(<TaglineTyper phrases={PHRASES} />);
    const visible = container.querySelector('[aria-hidden="true"]');

    localStorage.setItem(MOTION_KEY, 'on');
    act(() => {
      window.dispatchEvent(new CustomEvent(MOTION_CHANGE_EVENT, { detail: { on: true } }));
    });
    vi.advanceTimersByTime(FIRST_STEPS_MS);
    expect(visible?.textContent).toBe(PHRASES[0]);
    expect(vi.getTimerCount()).toBe(0);

    activate();
    vi.advanceTimersByTime(FIRST_STEPS_MS);
    expect(visible?.textContent).toBe(TYPED_PREFIX);
  });

  it('leaves the line alone when the page is torn down before activation', () => {
    const { container, unmount } = render(<TaglineTyper phrases={PHRASES} />);
    const visible = container.querySelector('[aria-hidden="true"]');
    unmount();

    activate();
    vi.advanceTimersByTime(FIRST_STEPS_MS);
    expect(visible?.textContent).toBe(PHRASES[0]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
