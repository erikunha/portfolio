import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectVitals } from '@/features/measured/ui/collect.client';

type Report = (metric: unknown) => void;
const handlers: Record<string, Report> = {};

vi.mock('web-vitals/attribution', () => ({
  onLCP: (cb: Report) => {
    handlers.LCP = cb;
  },
  onINP: (cb: Report) => {
    handlers.INP = cb;
  },
  onCLS: (cb: Report) => {
    handlers.CLS = cb;
  },
}));

class RecordingBlob {
  constructor(
    readonly parts: string[],
    readonly options: { type: string },
  ) {}
}

const beacon = vi.fn((_url: string, _body: RecordingBlob) => true);
const bodies = () => beacon.mock.calls.map(([, blob]) => JSON.parse(blob.parts.join('')));
const sentValues = () =>
  bodies().flatMap((body) => body.metrics.map((metric: { value: number }) => metric.value));

const inp = (value: number, unique = '1111111111111') => ({
  name: 'INP',
  id: `v6-1700000000000-${unique}`,
  value,
  navigationType: 'navigate',
  navigationURL: 'https://site.test/pt/cv?secret=1#frag',
  attribution: {
    interactionType: 'pointer',
    inputDelay: 1,
    processingDuration: 2,
    presentationDelay: 3,
  },
});

const cls = (value: number) => ({
  name: 'CLS',
  id: 'v6-1700000000000-2222222222222',
  value,
  navigationType: 'navigate',
  attribution: {},
});

function hide(): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
}

describe('collectVitals after the first hide', () => {
  beforeEach(() => {
    beacon.mockClear();
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
    vi.stubGlobal('Blob', RecordingBlob);
    window.history.replaceState({}, '', '/pt/cv');
    collectVitals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the newer value of a metric under the same id, with no timestamp', () => {
    handlers.INP?.(inp(120));
    hide();
    handlers.INP?.(inp(480));
    hide();

    const sent = bodies().flatMap((body) => body.metrics);
    expect(sentValues()).toEqual([120, 480]);
    expect(sent.map((metric) => metric.id)).toEqual(['1111111111111', '1111111111111']);
    expect(bodies()[1]).not.toHaveProperty('firstOfView');
  });

  it('gives CLS and INP of one view different ids', () => {
    handlers.CLS?.(cls(0.1));
    handlers.INP?.(inp(120));
    hide();

    expect(bodies()[0].metrics.map((metric: { id: string }) => metric.id)).toEqual([
      '2222222222222',
      '1111111111111',
    ]);
  });

  it('sends nothing on a later hide when the value did not change', () => {
    handlers.CLS?.(cls(0.1));
    hide();
    handlers.CLS?.(cls(0.100001));
    hide();

    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it('keeps the newest value reported between two hides', () => {
    handlers.INP?.(inp(120));
    handlers.INP?.(inp(300));
    hide();

    expect(sentValues()).toEqual([300]);
  });

  it('ignores a second measurement of a metric it already sent', () => {
    handlers.INP?.(inp(120));
    hide();
    handlers.INP?.(inp(480, '3333333333333'));
    hide();

    expect(sentValues()).toEqual([120]);
  });

  it('carries an update and a first value in one beacon that spends one update', () => {
    handlers.INP?.(inp(100));
    hide();
    handlers.INP?.(inp(200));
    handlers.CLS?.(cls(0.1));
    hide();
    for (const value of [300, 400]) {
      handlers.INP?.(inp(value));
      hide();
    }

    expect(
      bodies().map((body) => body.metrics.map((metric: { value: number }) => metric.value)),
    ).toEqual([[100], [200, 0.1], [300]]);
  });

  it('stops resending after two updates of a page view', () => {
    for (const value of [100, 200, 300, 400, 500]) {
      handlers.INP?.(inp(value));
      hide();
    }

    expect(sentValues()).toEqual([100, 200, 300]);
  });

  it('still sends a first value after both updates are spent', () => {
    for (const value of [0.1, 0.2, 0.3]) {
      handlers.CLS?.(cls(value));
      hide();
    }
    handlers.CLS?.(cls(0.4));
    handlers.INP?.(inp(120));
    hide();

    expect(sentValues()).toEqual([0.1, 0.2, 0.3, 120]);
  });

  it('names the page the metric was measured on after a client navigation', () => {
    window.history.pushState({}, '', '/links/en');
    handlers.INP?.(inp(120));
    hide();

    expect(bodies()[0].path).toBe('/pt/cv');
  });

  it('names the current page when the library has no navigation URL', () => {
    handlers.CLS?.(cls(0.1));
    hide();

    expect(bodies()[0].path).toBe('/pt/cv');
  });
});
