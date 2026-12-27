import { createElement } from 'react';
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

function makeCtx() {
  return {
    font: '',
    fillStyle: '',
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
  };
}

describe('MatrixRain: visibility change pause/resume', () => {
  let mounted: MountedClient;
  let rafCallbacks: FrameRequestCallback[];

  beforeEach(() => {
    declareRainTheme();
    rafCallbacks = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb();
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
  });

  afterEach(() => {
    clearRainTheme();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('pauses the loop when document becomes hidden', async () => {
    const { MatrixRain } = await import('@/features/motion/ui/MatrixRain/MatrixRain.client');

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      makeCtx() as unknown as CanvasRenderingContext2D,
    );

    mounted = await mountClient(createElement(MatrixRain));

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(cancelAnimationFrame).toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });

  it('resumes the loop when document becomes visible', async () => {
    const { MatrixRain } = await import('@/features/motion/ui/MatrixRain/MatrixRain.client');

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      makeCtx() as unknown as CanvasRenderingContext2D,
    );

    mounted = await mountClient(createElement(MatrixRain));

    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    const rafCountAfterPause = rafCallbacks.length;

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(rafCallbacks.length).toBeGreaterThan(rafCountAfterPause);
  });
});

describe('MatrixRain: sysfail:start / sysfail:end events', () => {
  let mounted: MountedClient;
  let rafCallbacks: FrameRequestCallback[];

  beforeEach(() => {
    declareRainTheme();
    rafCallbacks = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb();
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
  });

  afterEach(() => {
    clearRainTheme();
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('pauses canvas loop on sysfail:start event', async () => {
    const { MatrixRain } = await import('@/features/motion/ui/MatrixRain/MatrixRain.client');

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      makeCtx() as unknown as CanvasRenderingContext2D,
    );

    mounted = await mountClient(createElement(MatrixRain));

    window.dispatchEvent(new CustomEvent('sysfail:start'));

    expect(cancelAnimationFrame).toHaveBeenCalled();
  });

  it('resumes canvas loop on sysfail:end event', async () => {
    const { MatrixRain } = await import('@/features/motion/ui/MatrixRain/MatrixRain.client');

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      makeCtx() as unknown as CanvasRenderingContext2D,
    );

    mounted = await mountClient(createElement(MatrixRain));

    window.dispatchEvent(new CustomEvent('sysfail:start'));
    const rafCountAfterPause = rafCallbacks.length;

    window.dispatchEvent(new CustomEvent('sysfail:end'));
    expect(rafCallbacks.length).toBeGreaterThan(rafCountAfterPause);
  });

  it('removes sysfail listeners on unmount', async () => {
    const { MatrixRain } = await import('@/features/motion/ui/MatrixRain/MatrixRain.client');

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      makeCtx() as unknown as CanvasRenderingContext2D,
    );

    mounted = await mountClient(createElement(MatrixRain));
    mounted.unmount();

    const rafCountAfterUnmount = rafCallbacks.length;

    window.dispatchEvent(new CustomEvent('sysfail:end'));
    expect(rafCallbacks.length).toBe(rafCountAfterUnmount);
  });
});
