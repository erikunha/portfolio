import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pulls } from '@/tests/support/city-pulls';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installResizeObserver } from '@/tests/support/resize-observer';
import { installFakeWebgl } from '@/tests/support/webgl';
import { type CityParts, mountCity } from './city';
import { navigator } from './nav/navigator';

const ON_STAGE = { width: 800, height: 350 };
const SMOOTH_MS = 16;
const SLOW_MS = 100;

const words = { open: '', soFar: '', file: '', files: '', line: '', lines: '' };

function page(): CityParts {
  const root = document.body.appendChild(document.createElement('div'));
  const make = (tag: string) => root.appendChild(document.createElement(tag));
  make('canvas');
  const range = root.appendChild(document.createElement('input'));
  range.type = 'range';
  return {
    root,
    range,
    layer: make('div'),
    line: make('i'),
    box: make('div'),
    head: make('div'),
    title: make('div'),
    foot: make('div'),
    said: make('output'),
  };
}

let sight: ReturnType<typeof installIntersectionObserver>;

beforeEach(() => {
  vi.useFakeTimers();
  installFakeWebgl(ON_STAGE);
  sight = installIntersectionObserver();
  installResizeObserver();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function drawnEvery(frameMs: number, forMs: number) {
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) =>
    window.setTimeout(() => draw(performance.now()), frameMs),
  );
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  mountCity(page(), {
    pulls: pulls(40, 1),
    checks: 360,
    until: '2026-12-26',
    locale: 'en-US',
    words,
    narrow: () => false,
    motion: (apply) => {
      apply(true);
      return () => undefined;
    },
    state: {},
    drive: navigator(
      {
        moved: () => undefined,
        moving: () => undefined,
        picked: () => undefined,
        framed: () => undefined,
        ready: () => undefined,
      },
      () => false,
    ).drive,
  });
  await vi.advanceTimersByTimeAsync(100);
  const canvas = sight.latest().observed[0] as HTMLCanvasElement;
  sight.intersectAll(canvas, true);
  await vi.advanceTimersByTimeAsync(forMs);
  return canvas;
}

describe('the city on a device that draws slowly', () => {
  it('draws half the pixels each way, on the same canvas, and then keeps that size', async () => {
    const canvas = await drawnEvery(SLOW_MS, 10_000);
    expect(canvas.isConnected).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([400, 175]);
  });

  it('keeps every pixel on a device that draws in time', async () => {
    const canvas = await drawnEvery(SMOOTH_MS, 10_000);
    expect([canvas.width, canvas.height]).toEqual([800, 350]);
  });

  it('keeps every pixel after a single long wait', async () => {
    const canvas = await drawnEvery(SMOOTH_MS, 1000);
    vi.setSystemTime(Date.now() + 5000);
    await vi.advanceTimersByTimeAsync(1000);
    expect([canvas.width, canvas.height]).toEqual([800, 350]);
  });
});
