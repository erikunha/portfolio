import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const AUTOMATED_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36';
const PERSON_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

const idleTasks: (() => void)[] = [];
const beacon = vi.fn((_url: string, _body: RecordingBlob) => true);

class RecordingBlob {
  constructor(
    readonly parts: string[],
    readonly options: { type: string },
  ) {}
}

function setNavigator(name: 'webdriver' | 'userAgent' | 'sendBeacon', value: unknown) {
  Object.defineProperty(navigator, name, { configurable: true, value });
}

async function start() {
  const { startVitalsReporting } = await import('@/features/measured/ui/report.client');
  startVitalsReporting();
}

function runIdle() {
  for (const task of idleTasks.splice(0)) task();
}

function sentBodies(): { url: string; type: string; text: string }[] {
  return beacon.mock.calls.map(([url, blob]) => ({
    url,
    type: blob.options.type,
    text: blob.parts.join(''),
  }));
}

describe('an automated load is counted, never measured', () => {
  beforeEach(() => {
    vi.resetModules();
    idleTasks.length = 0;
    beacon.mockClear();
    setNavigator('sendBeacon', beacon);
    setNavigator('webdriver', false);
    setNavigator('userAgent', PERSON_UA);
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (task: () => void) => idleTasks.push(task),
    });
    vi.stubGlobal('PerformanceObserver', class {});
    vi.stubGlobal('Blob', RecordingBlob);
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'requestIdleCallback');
    setNavigator('webdriver', false);
    setNavigator('userAgent', PERSON_UA);
  });

  it.each([
    ['navigator.webdriver is true', () => setNavigator('webdriver', true)],
    ['the user agent is headless', () => setNavigator('userAgent', AUTOMATED_UA)],
  ])('sends one count-only beacon after idle when %s', async (_label, automate) => {
    automate();
    await start();

    expect(beacon).not.toHaveBeenCalled();
    runIdle();

    expect(sentBodies()).toEqual([
      { url: '/api/vitals', type: 'application/json', text: '{"automated":true}' },
    ]);
  });

  it('carries no metric, path, viewport or user agent in the count beacon', async () => {
    setNavigator('userAgent', AUTOMATED_UA);
    await start();
    runIdle();

    const [sent] = sentBodies();
    for (const fragment of ['metrics', 'path', 'vw', 'Chrome', 'Mozilla']) {
      expect(sent?.text).not.toContain(fragment);
    }
  });

  it('sends the count once per load, not again on hide or a second start', async () => {
    setNavigator('webdriver', true);
    const { startVitalsReporting } = await import('@/features/measured/ui/report.client');
    startVitalsReporting();
    startVitalsReporting();
    runIdle();
    window.dispatchEvent(new Event('pagehide'));
    document.dispatchEvent(new Event('visibilitychange'));

    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it('sends no count beacon for a person', async () => {
    await start();
    expect(idleTasks).toHaveLength(1);
    expect(beacon).not.toHaveBeenCalled();
  });
});
