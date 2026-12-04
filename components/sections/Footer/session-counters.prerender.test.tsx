import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUptime } from './session-counters';

const PRERENDER_MS = 80_000;
const NOW_MS = 90_000;
const TICK_MS = 1000;
const UPTIME_SELECTOR = '[data-sess="uptime"]';
const PRERENDERING_CHANGE = 'prerenderingchange';

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

function Harness() {
  const ref = useRef<HTMLDivElement>(null);
  useUptime(ref);
  return (
    <div ref={ref}>
      <b data-sess="uptime" />
    </div>
  );
}

function reportActivationAt(activationStart: number) {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { activationStart } as PerformanceNavigationTiming,
  ]);
}

describe('uptime on a page that was prerendered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setHidden(false);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'prerendering');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('counts from activation, not from the start of the prerender', () => {
    vi.spyOn(performance, 'now').mockReturnValue(NOW_MS);
    reportActivationAt(PRERENDER_MS);
    const mounted = render(<Harness />);
    expect(mounted.container.querySelector(UPTIME_SELECTOR)?.textContent).toBe('00:00:10');

    vi.spyOn(performance, 'now').mockReturnValue(NOW_MS + 3 * TICK_MS);
    act(() => {
      vi.advanceTimersByTime(TICK_MS);
    });
    expect(mounted.container.querySelector(UPTIME_SELECTOR)?.textContent).toBe('00:00:13');
    mounted.unmount();
  });

  it('writes nothing while prerendered, not even when it turns visible just before activation', () => {
    setPrerendering(true);
    setHidden(true);
    vi.spyOn(performance, 'now').mockReturnValue(PRERENDER_MS);
    const mounted = render(<Harness />);
    expect(mounted.container.querySelector(UPTIME_SELECTOR)?.textContent).toBe('');

    vi.spyOn(performance, 'now').mockReturnValue(NOW_MS);
    act(() => {
      setHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(
      mounted.container.querySelector(UPTIME_SELECTOR)?.textContent,
      'Chrome fires visibilitychange before prerenderingchange, while activationStart is still 0',
    ).toBe('');

    reportActivationAt(PRERENDER_MS);
    act(() => {
      setPrerendering(false);
      document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    });
    expect(mounted.container.querySelector(UPTIME_SELECTOR)?.textContent).toBe('00:00:10');

    vi.spyOn(performance, 'now').mockReturnValue(NOW_MS + 2 * TICK_MS);
    act(() => {
      vi.advanceTimersByTime(TICK_MS);
    });
    expect(mounted.container.querySelector(UPTIME_SELECTOR)?.textContent).toBe('00:00:12');
    mounted.unmount();
  });
});
