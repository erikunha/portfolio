import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installResizeObserver, type ResizeObserverStub } from '@/tests/support/resize-observer';
import { cancelPendingAlignment, scrollToStart } from './scroll-align';

const AIM = 5294;
const SHRUNK_BY = 7;
const DRAGGED_TO = 5900;
const PAST_THE_WATCH_MS = 5000;

let observers: ResizeObserverStub;
let top: number;
let target: HTMLElement;

function layoutShrinksAboveTarget() {
  top -= SHRUNK_BY;
  observers.resizeAll(document.body, { width: 0, height: top });
}

function land() {
  scrollToStart(target, 'auto');
  window.dispatchEvent(new Event('scrollend'));
}

describe('scrollToStart while the page above still settles', () => {
  beforeEach(() => {
    top = AIM;
    vi.stubGlobal('scrollY', 0);
    observers = installResizeObserver();
    target = document.body.appendChild(document.createElement('section'));
    target.getBoundingClientRect = () => ({ top: top - window.scrollY }) as DOMRect;
    target.scrollIntoView = () => {
      vi.stubGlobal('scrollY', top);
    };
  });

  afterEach(() => {
    cancelPendingAlignment();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('keeps the section on its mark each time the content above it shrinks', () => {
    land();
    layoutShrinksAboveTarget();
    expect(target.getBoundingClientRect().top).toBe(0);
    layoutShrinksAboveTarget();
    expect(target.getBoundingClientRect().top).toBe(0);
  });

  it('leaves a reader who dragged the scroll bar where they are', () => {
    land();
    vi.stubGlobal('scrollY', DRAGGED_TO);
    window.dispatchEvent(new Event('scrollend'));
    layoutShrinksAboveTarget();
    expect(window.scrollY).toBe(DRAGGED_TO);
  });

  it('leaves a reader who is still dragging the scroll bar where they are', () => {
    land();
    vi.stubGlobal('scrollY', DRAGGED_TO);
    layoutShrinksAboveTarget();
    expect(window.scrollY).toBe(DRAGGED_TO);
    layoutShrinksAboveTarget();
    expect(window.scrollY).toBe(DRAGGED_TO);
  });

  it('goes on following the section after the browser kept it in place itself', () => {
    land();
    vi.stubGlobal('scrollY', AIM - SHRUNK_BY);
    layoutShrinksAboveTarget();
    layoutShrinksAboveTarget();
    expect(target.getBoundingClientRect().top).toBe(0);
  });

  it('follows a section that was already on its mark, where nothing scrolls', () => {
    vi.stubGlobal('scrollY', AIM);
    scrollToStart(target, 'smooth');
    layoutShrinksAboveTarget();
    expect(target.getBoundingClientRect().top).toBe(0);
  });

  it.each(['wheel', 'touchstart', 'keydown', 'pointerdown'])(
    'stops following the section after the reader acts by %s',
    (type) => {
      land();
      window.dispatchEvent(new Event(type));
      layoutShrinksAboveTarget();
      expect(window.scrollY).toBe(AIM);
    },
  );

  it('stops following the section when the watch runs out', () => {
    vi.useFakeTimers();
    land();
    vi.advanceTimersByTime(PAST_THE_WATCH_MS);
    layoutShrinksAboveTarget();
    expect(window.scrollY).toBe(AIM);
  });
});
