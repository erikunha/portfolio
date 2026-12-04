import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaltClock } from './Footer.client';

const LABEL = 'halted at';
const HALT_SELECTOR = '[data-sess="halt"]';
const PRERENDERING_CHANGE = 'prerenderingchange';
const PRERENDER_START = new Date(2026, 0, 1, 10, 0, 0);
const ACTIVATION = new Date(2026, 0, 1, 10, 2, 30);

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

describe('HaltClock on a page that was prerendered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'prerendering');
    vi.useRealTimers();
  });

  it('stays empty while unseen and stamps the activation time, not the prerender time', () => {
    setPrerendering(true);
    vi.setSystemTime(PRERENDER_START);
    const mounted = render(<HaltClock label={LABEL} />);
    expect(mounted.container.querySelector(HALT_SELECTOR)?.textContent).toBe('');

    vi.setSystemTime(ACTIVATION);
    act(() => {
      setPrerendering(false);
      document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    });
    expect(mounted.container.querySelector(HALT_SELECTOR)?.textContent).toBe('10:02:30');
    mounted.unmount();
  });

  it('stamps the load time on an ordinary load', () => {
    vi.setSystemTime(PRERENDER_START);
    const mounted = render(<HaltClock label={LABEL} />);
    expect(mounted.container.querySelector(HALT_SELECTOR)?.textContent).toBe('10:00:00');
    mounted.unmount();
  });

  it('never stamps when torn down before activation', () => {
    setPrerendering(true);
    const mounted = render(<HaltClock label={LABEL} />);
    const stamp = mounted.container.querySelector(HALT_SELECTOR);
    mounted.unmount();
    vi.setSystemTime(ACTIVATION);
    act(() => {
      setPrerendering(false);
      document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    });
    expect(stamp?.textContent).toBe('');
  });
});
