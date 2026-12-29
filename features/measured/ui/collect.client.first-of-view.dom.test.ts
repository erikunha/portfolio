import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const cls = {
  name: 'CLS',
  id: 'v6-1700000000000-2222222222222',
  value: 0.05,
  navigationType: 'navigate',
  attribution: {},
};
const inp = {
  name: 'INP',
  id: 'v6-1700000000000-1111111111111',
  value: 120,
  navigationType: 'navigate',
  attribution: {
    interactionType: 'pointer',
    inputDelay: 10,
    processingDuration: 80,
    presentationDelay: 30,
  },
};

const bodies = () => beacon.mock.calls.map(([, blob]) => JSON.parse(blob.parts.join('')));

describe('collectVitals marks only the first beacon of a page view', () => {
  beforeEach(() => {
    beacon.mockClear();
    for (const key of Object.keys(handlers)) delete handlers[key];
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
    vi.stubGlobal('Blob', RecordingBlob);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends firstOfView true on the first flush and leaves it out of every later one', async () => {
    const { collectVitals } = await import('@/features/measured/ui/collect.client');
    collectVitals();

    handlers.CLS?.(cls);
    window.dispatchEvent(new Event('pagehide'));
    handlers.INP?.(inp);
    window.dispatchEvent(new Event('pagehide'));

    const [first, later] = bodies();
    expect(bodies()).toHaveLength(2);
    expect(first).toMatchObject({ firstOfView: true });
    expect(later).not.toHaveProperty('firstOfView');
  });
});
