import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const EVENT_TYPE = 'event';
const INTERACTION_MS = 80;

type Deliver = (list: { getEntries: () => PerformanceEntry[] }) => void;

let observers: EventObserver[];
let idleTasks: (() => void)[];
const beacon = vi.fn((_url: string, _body: RecordingBlob) => true);

class RecordingBlob {
  constructor(
    readonly parts: string[],
    readonly options: { type: string },
  ) {}
}

class EventObserver {
  static supportedEntryTypes = [EVENT_TYPE];
  private readonly types: string[] = [];

  constructor(private readonly callback: Deliver) {}

  observe({ type }: { type: string }): void {
    this.types.push(type);
    observers.push(this);
  }

  deliver(entries: PerformanceEntry[]): void {
    if (this.types.includes(EVENT_TYPE)) this.callback({ getEntries: () => entries });
  }

  takeRecords(): PerformanceEntry[] {
    return [];
  }

  disconnect(): void {
    this.types.length = 0;
  }
}

class EventTimingStub {}
Object.defineProperty(EventTimingStub.prototype, 'interactionId', { value: 0 });

async function deliverOneClick(): Promise<void> {
  const click = {
    entryType: EVENT_TYPE,
    name: 'pointerdown',
    interactionId: 7,
    startTime: 500,
    duration: INTERACTION_MS,
    processingStart: 505,
    processingEnd: 560,
    target: null,
  } as unknown as PerformanceEntry;
  for (const observer of new Set(observers)) observer.deliver([click]);
  await Promise.resolve();
}

function leaveThePage(): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

const sentMetrics = () =>
  beacon.mock.calls.flatMap(([, blob]) => JSON.parse(blob.parts.join('')).metrics);

describe('collectVitals when the view is hidden around an interaction', () => {
  beforeEach(async () => {
    observers = [];
    idleTasks = [];
    beacon.mockClear();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
    vi.stubGlobal('Blob', RecordingBlob);
    vi.stubGlobal('PerformanceObserver', EventObserver);
    vi.stubGlobal('PerformanceEventTiming', EventTimingStub);
    vi.stubGlobal('requestIdleCallback', (task: () => void) => idleTasks.push(task));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const { collectVitals } = await import('@/features/measured/ui/collect.client');
    collectVitals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends INP when the browser turned idle before the view was hidden', async () => {
    await deliverOneClick();
    for (const task of idleTasks.splice(0)) task();
    leaveThePage();

    expect(sentMetrics()).toEqual([
      expect.objectContaining({ name: 'INP', value: INTERACTION_MS }),
    ]);
  });

  it('sends INP when the view is hidden while its entries still wait for idle', async () => {
    await deliverOneClick();
    leaveThePage();

    expect(sentMetrics()).toEqual([
      expect.objectContaining({ name: 'INP', value: INTERACTION_MS }),
    ]);
  });
});
