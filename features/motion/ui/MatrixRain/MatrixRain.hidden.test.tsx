import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { clearRainTheme, declareRainTheme } from '@/features/motion/testing/rain-theme';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';

describe('MatrixRain while its canvas is out of view', () => {
  let mounted: MountedClient;
  let observer: ReturnType<typeof installIntersectionObserver>;
  let idle: () => void;
  const frames = vi.fn(() => 1);
  const stopped = vi.fn();

  beforeEach(() => {
    declareRainTheme();
    vi.stubGlobal('requestAnimationFrame', frames);
    vi.stubGlobal('cancelAnimationFrame', stopped);
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      idle = callback;
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    observer = installIntersectionObserver();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    clearRainTheme();
    mounted.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function report(isIntersecting: boolean) {
    observer.latest().intersect([{ target: document.body, isIntersecting }]);
  }

  async function mount() {
    const { MatrixRain } = await import('./MatrixRain.client');
    mounted = await mountClient(createElement(MatrixRain, { fontSize: 16, speed: 0.7 }));
  }

  it('asks for no frame before the first view report', async () => {
    await mount();
    act(() => idle());

    expect(frames).not.toHaveBeenCalled();
  });

  it('asks for no frame while out of view, then draws once it comes into view', async () => {
    await mount();
    act(() => report(false));
    act(() => idle());
    expect(frames).not.toHaveBeenCalled();

    act(() => report(true));

    expect(frames).toHaveBeenCalled();
  });

  it('stops the frames when it leaves the view after drawing', async () => {
    await mount();
    act(() => report(true));
    act(() => idle());
    expect(frames).toHaveBeenCalled();

    act(() => report(false));

    expect(stopped).toHaveBeenCalled();
  });
});
