import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idleTasks: (() => void)[] = [];
const beacon = vi.fn(() => true);

function setNavigator(name: 'webdriver' | 'userAgent' | 'sendBeacon', value: unknown) {
  Object.defineProperty(navigator, name, { configurable: true, value });
}

async function start() {
  const { startVitalsReporting } = await import('@/lib/vitals/report.client');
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

  it('schedules nothing and sends nothing when navigator.webdriver is true', async () => {
    setNavigator('webdriver', true);
    await start();

    expect(idleTasks).toHaveLength(0);
    window.dispatchEvent(new Event('pagehide'));
    expect(beacon).not.toHaveBeenCalled();
  });

  it('still starts for a browser that is not automated', async () => {
    await start();

    expect(idleTasks).toHaveLength(1);
  });
});
