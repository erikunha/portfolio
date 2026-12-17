import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { SYSFAIL_END, SYSFAIL_START } from '@/lib/dom/events';

describe('CRTOverlay owns the frame governor', () => {
  let mounted: MountedClient | undefined;
  let scheduled: number;
  let cancelled: number;

  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    scheduled = 0;
    cancelled = 0;
    vi.stubGlobal('requestAnimationFrame', () => {
      scheduled++;
      return scheduled;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      cancelled++;
    });
  });

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('measures frames while mounted and publishes the level on the document element', async () => {
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));

    await vi.waitFor(() => expect(scheduled, 'the overlay must start sampling frames').toBe(1));
    expect(document.documentElement.dataset.crtLevel).toBe('0');
  });

  it('stops measuring and clears the level on unmount', async () => {
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));
    await vi.waitFor(() => expect(scheduled).toBe(1));
    mounted.unmount();
    mounted = undefined;

    expect(cancelled).toBe(1);
    expect(document.documentElement.hasAttribute('data-crt-level')).toBe(false);
  });

  it('measures nothing while the motion preference is off', async () => {
    localStorage.setItem('erik.motion', 'off');
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));
    await vi.waitFor(() => expect(document.documentElement.dataset.crtLevel).toBe('0'));

    expect(scheduled).toBe(0);
  });

  it('does not start the governor when it unmounts before the module has loaded', async () => {
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let markLoaded: () => void = () => undefined;
    const loaded = new Promise<void>((resolve) => {
      markLoaded = resolve;
    });
    vi.doMock('@/features/motion/ui/CRTOverlay/frame-governor', async () => {
      await gate;
      const actual = await vi.importActual('@/features/motion/ui/CRTOverlay/frame-governor');
      markLoaded();
      return actual;
    });
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));
    mounted.unmount();
    mounted = undefined;

    openGate();
    await loaded;
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await vi.advanceTimersByTimeAsync(0);

    expect(scheduled, 'a late module load must not start a governor nobody holds').toBe(0);
    expect(document.documentElement.hasAttribute('data-crt-level')).toBe(false);
    vi.doUnmock('@/lib/motion/frame-governor');
  });

  it('reports a governor chunk that fails to load instead of leaving an unhandled rejection', async () => {
    const report = vi.fn();
    vi.doMock('@/lib/errors/report-client-error.client', () => ({ reportClientError: report }));
    vi.doMock('@/features/motion/ui/CRTOverlay/frame-governor', () =>
      Promise.reject(new Error('chunk load failed')),
    );
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));
    await vi.waitFor(() =>
      expect(report).toHaveBeenCalledWith(expect.any(String), expect.any(Error)),
    );
    vi.doUnmock('@/lib/motion/frame-governor');
    vi.doUnmock('@/lib/errors/report-client-error.client');
  });

  it('hands the governor the system-failure event names it listens for', async () => {
    const acquire = vi.fn(() => () => undefined);
    vi.doMock('@/features/motion/ui/CRTOverlay/frame-governor', () => ({
      acquireFrameGovernor: acquire,
    }));
    const { CRTOverlay } = await import('./CRTOverlay.client');
    mounted = await mountClient(createElement(CRTOverlay));
    await vi.waitFor(() => expect(acquire).toHaveBeenCalledTimes(1));
    expect(acquire).toHaveBeenCalledWith({ start: SYSFAIL_START, end: SYSFAIL_END });
    vi.doUnmock('@/lib/motion/frame-governor');
  });
});
