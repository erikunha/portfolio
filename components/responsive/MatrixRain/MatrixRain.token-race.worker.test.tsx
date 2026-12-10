import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRainTheme, declareRainTheme, RAIN_TEST_HEAD } from '@/__tests__/helpers/rain-theme';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import type { RainWorkerMessage } from './rain-draw';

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

class FakeWorker {
  static instances: FakeWorker[] = [];
  messages: RainWorkerMessage[] = [];
  postMessage(message: RainWorkerMessage) {
    this.messages.push(message);
  }
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
  terminate = vi.fn();
  constructor() {
    FakeWorker.instances.push(this);
  }
}

class TextRendering2D {}

function sent(type: RainWorkerMessage['type']): RainWorkerMessage[] {
  return FakeWorker.instances.flatMap((worker) => worker.messages.filter((m) => m.type === type));
}

describe('MatrixRain on the worker path when its theme tokens are not resolvable at idle time', () => {
  let mounted: MountedClient | undefined;
  let idleCallbacks: Array<() => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    clearRainTheme();
    vi.resetModules();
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

  async function mountAndIdle() {
    const { MatrixRain } = await import('./MatrixRain.client');
    mounted = await mountClient(createElement(MatrixRain, { fontSize: 16, speed: 0.7 }));
    await act(async () => {
      for (const callback of idleCallbacks) callback();
    });
  }

  it('posts no palette and no open run gate to the worker before the tokens resolve', async () => {
    await mountAndIdle();
    expect(FakeWorker.instances.length, 'the worker path is taken').toBeGreaterThan(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(NEVER_LOADS_MS);
    });

    expect(sent('resize'), 'the worker must never be sized with unresolved tokens').toEqual([]);
    expect(
      sent('run').some((m) => m.type === 'run' && m.open),
      'the worker must not start drawing',
    ).toBe(false);
  });

  it('sizes the worker with the resolved palette once the stylesheet applies', async () => {
    await mountAndIdle();
    declareRainTheme();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LATE_STYLESHEET_MS);
    });

    const resizes = sent('resize');
    expect(resizes.length).toBeGreaterThan(0);
    for (const message of resizes) {
      if (message.type !== 'resize') continue;
      expect(message.palette.head).toBe(RAIN_TEST_HEAD);
      expect(Object.values(message.palette).every((value) => value !== '')).toBe(true);
    }
  });
});
