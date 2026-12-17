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
const LATE_STYLESHEET_MS = 3000;
const NEVER_LOADS_MS = 600000;

describe('MatrixRain when its theme tokens are not resolvable at idle time', () => {
  let mounted: MountedClient;
  let idleCallbacks: Array<() => void>;
  let raf: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    clearRainTheme();
    vi.resetModules();
    idleCallbacks = [];
    raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCallbacks.push(cb);
      return idleCallbacks.length;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      fillStyle: '',
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    clearRainTheme();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  async function mountAndIdle() {
    const { MatrixRain } = await import('./MatrixRain.client');
    mounted = await mountClient(createElement(MatrixRain, { fontSize: 16, speed: 0.7 }));
    await act(async () => {
      for (const callback of idleCallbacks) callback();
    });
  }

  it('does not throw from the idle callback and starts once the stylesheet applies', async () => {
    await mountAndIdle();
    expect(raf, 'no frame may run before the tokens resolve').not.toHaveBeenCalled();

    declareRainTheme();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LATE_STYLESHEET_MS);
    });

    expect(raf, 'the rain starts once the tokens resolve').toHaveBeenCalled();
  });

  it('stays off without throwing when the stylesheet never applies', async () => {
    await mountAndIdle();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(NEVER_LOADS_MS);
    });

    expect(raf).not.toHaveBeenCalled();
  });

  it('waits while any one rain token is still missing', async () => {
    await mountAndIdle();
    declareRainTheme();
    document.documentElement.style.removeProperty('--rain-tail-alpha');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(LATE_STYLESHEET_MS);
    });

    expect(raf, 'a partial theme must not start the rain').not.toHaveBeenCalled();
  });

  it('stops retrying once unmounted', async () => {
    await mountAndIdle();
    mounted.unmount();

    declareRainTheme();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LATE_STYLESHEET_MS);
    });

    expect(raf, 'an unmounted rain must not start').not.toHaveBeenCalled();
  });
});
