import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idleTasks: (() => void)[] = [];
const beacon = vi.fn(() => true);

function setNavigator(name: 'webdriver' | 'userAgent' | 'sendBeacon', value: unknown) {
  Object.defineProperty(navigator, name, { configurable: true, value });
}

async function start() {
  const { startVitalsReporting } = await import('@/features/measured/ui/report.client');
  startVitalsReporting();
}

describe('startVitalsReporting in an automated browser', () => {
  beforeEach(() => {
    vi.resetModules();
    idleTasks.length = 0;
    beacon.mockClear();
    setNavigator('sendBeacon', beacon);
    setNavigator('webdriver', false);
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (task: () => void) => idleTasks.push(task),
    });
    vi.stubGlobal('PerformanceObserver', class {});
    Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'requestIdleCallback');
    setNavigator('webdriver', false);
  });

  it('collects no metric when navigator.webdriver is true: the one idle task only counts the load', async () => {
    setNavigator('webdriver', true);
    await start();

    expect(idleTasks).toHaveLength(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(beacon).not.toHaveBeenCalled();
    for (const task of idleTasks.splice(0)) task();
    window.dispatchEvent(new Event('pagehide'));
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(idleTasks).toHaveLength(0);
  });

  it('still starts for a browser that is not automated', async () => {
    await start();

    expect(idleTasks).toHaveLength(1);
  });
});
