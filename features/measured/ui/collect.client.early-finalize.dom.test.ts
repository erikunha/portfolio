import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const LCP_TYPE = 'largest-contentful-paint';
const LCP_START_MS = 1200;

let held: UndeliveredObserver[];
let idleTasks: (() => void)[];
const beacon = vi.fn((_url: string, _body: RecordingBlob) => true);

class RecordingBlob {
  constructor(
    readonly parts: string[],
    readonly options: { type: string },
  ) {}
}

class UndeliveredObserver {
  static supportedEntryTypes = [LCP_TYPE];
  readonly records: PerformanceEntry[] = [];

  constructor(
    private readonly callback: (list: { getEntries: () => PerformanceEntry[] }) => void,
  ) {}

  async deliver(): Promise<void> {
    const entries = this.takeRecords();
    this.callback({ getEntries: () => entries });
    await Promise.resolve();
  }

  observe({ type }: { type: string }): void {
    if (type !== LCP_TYPE) return;
    this.records.push({
      entryType: LCP_TYPE,
      startTime: LCP_START_MS,
      name: '',
      duration: 0,
    } as PerformanceEntry);
    held.push(this);
  }

  takeRecords(): PerformanceEntry[] {
    return this.records.splice(0);
  }

  disconnect(): void {
    this.records.length = 0;
  }
}

function clickFromTheVisitor(): void {
  const trusted = { type: 'click', isTrusted: true } as Event;
  for (const [type, listener] of vi.mocked(window.addEventListener).mock.calls) {
    if (type === 'click') (listener as EventListener)(trusted);
  }
}

function setVisibility(state: 'hidden' | 'visible'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
}

const sentMetrics = () =>
  beacon.mock.calls.flatMap(([, blob]) => JSON.parse(blob.parts.join('')).metrics);

describe('collectVitals when the page view ends before the paint entry is delivered', () => {
  beforeEach(async () => {
    held = [];
    idleTasks = [];
    beacon.mockClear();
    setVisibility('visible');
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
    vi.stubGlobal('Blob', RecordingBlob);
    vi.stubGlobal('PerformanceObserver', UndeliveredObserver);
    vi.stubGlobal('requestIdleCallback', (task: () => void) => idleTasks.push(task));
    vi.spyOn(window, 'addEventListener');
    const { collectVitals } = await import('@/features/measured/ui/collect.client');
    collectVitals();
    expect(held.length).toBeGreaterThan(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sends LCP when the entry is delivered before the click', async () => {
    await Promise.all(held.map((observer) => observer.deliver()));
    clickFromTheVisitor();
    for (const task of idleTasks.splice(0)) task();
    setVisibility('hidden');
    window.dispatchEvent(new Event('pagehide'));

    expect(sentMetrics()).toEqual([expect.objectContaining({ name: 'LCP', value: LCP_START_MS })]);
  });

  it('sends LCP when the visitor clicks and the browser turns idle first', () => {
    clickFromTheVisitor();
    for (const task of idleTasks.splice(0)) task();
    setVisibility('hidden');
    window.dispatchEvent(new Event('pagehide'));

    expect(sentMetrics()).toEqual([expect.objectContaining({ name: 'LCP', value: LCP_START_MS })]);
  });
});
