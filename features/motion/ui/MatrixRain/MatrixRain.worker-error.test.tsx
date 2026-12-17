import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { clearRainTheme, declareRainTheme } from '@/features/motion/testing/rain-theme';

const CANVAS_RECT = {
  width: 400,
  height: 300,
  top: 0,
  left: 0,
  right: 400,
  bottom: 300,
  x: 0,
  y: 0,
  toJSON: () => ({}),
} as DOMRect;
const STYLESHEET_MS = 100;

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    super();
    FakeWorker.instances.push(this);
  }
}

class TextRendering2D {}

describe('MatrixRain when its worker fails to load a module chunk', () => {
  let mounted: MountedClient | undefined;
  let idleCallbacks: Array<() => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    declareRainTheme();
    FakeWorker.instances = [];
    idleCallbacks = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCallbacks.push(cb);
      return idleCallbacks.length;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('OffscreenCanvasRenderingContext2D', TextRendering2D);
    Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', {
      configurable: true,
      value: vi.fn(() => ({ width: 300, height: 150 })),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
  });

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    clearRainTheme();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen');
    vi.useRealTimers();
  });

  it('handles the load error itself so the page reports no uncaught error', async () => {
    const { MatrixRain } = await import('./MatrixRain.client');
    mounted = await mountClient(createElement(MatrixRain, { fontSize: 16, speed: 0.7 }));
    await act(async () => {
      for (const callback of idleCallbacks) callback();
      await vi.advanceTimersByTimeAsync(STYLESHEET_MS);
    });
    const [worker] = FakeWorker.instances;
    expect(worker, 'the worker path is taken').toBeDefined();

    const loadFailure = new ErrorEvent('error', { cancelable: true, message: 'Load failed' });
    await act(async () => {
      worker?.dispatchEvent(loadFailure);
    });

    expect(loadFailure.defaultPrevented).toBe(true);
  });
});
