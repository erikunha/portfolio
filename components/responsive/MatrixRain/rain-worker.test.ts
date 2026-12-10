import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRainTheme, declareRainTheme } from '@/__tests__/helpers/rain-theme';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { CRT_BASE_TICK_MS } from '@/lib/crt-effect-stepper';
import { MOTION_CHANGE_EVENT } from '@/lib/motion-change';
import type { RainWorkerMessage } from './rain-draw';
import { rainFont } from './rain-tokens';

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

const FONT_SIZE = 16;
const GLYPH_ADVANCE = 9.6;
const SPEED = 0.7;
const FRAME_SPACING_MS = 50;
const FRAMES = 12;
const SECOND_MS = 1000;
const OVERLOADED_FRAME_MS = 100;

type Call = [string, ...unknown[]];

function makeRecordingCtx() {
  const calls: Call[] = [];
  let font = '';
  let fillStyle = '';
  const ctx = {
    get font() {
      return font;
    },
    set font(v: string) {
      font = v;
      calls.push(['font', v]);
    },
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = v;
      calls.push(['fillStyle', v]);
    },
    setTransform: (...args: unknown[]) => calls.push(['setTransform', ...args]),
    fillRect: (...args: unknown[]) => calls.push(['fillRect', ...args]),
    fillText: (...args: unknown[]) => calls.push(['fillText', ...args]),
    measureText: (text: string) => ({ width: text.length * GLYPH_ADVANCE }),
  };
  return { ctx, calls };
}

function makeOffscreen(recorder: ReturnType<typeof makeRecordingCtx>) {
  const getContext = vi.fn(() => recorder.ctx);
  return { width: 300, height: 150, getContext };
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  static failOnConstruct = false;
  messages: RainWorkerMessage[] = [];
  transfers: unknown[][] = [];
  listeners = new Map<string, (event: Event) => void>();
  terminated = false;
  constructor(
    public url: URL | string,
    public options?: WorkerOptions,
  ) {
    if (FakeWorker.failOnConstruct) throw new TypeError('module workers unsupported');
    FakeWorker.instances.push(this);
  }
  postMessage(message: RainWorkerMessage, transfer: unknown[] = []) {
    this.messages.push(message);
    this.transfers.push(transfer);
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  terminate() {
    this.terminated = true;
  }
  types() {
    return this.messages.map((m) => m.type);
  }
}

let rafCallbacks: FrameRequestCallback[];
let replies: unknown[];
let mounted: MountedClient | undefined;

function pump(frames: number, start = 0) {
  for (let i = 0; i < frames; i++) rafCallbacks.shift()?.(start + (i + 1) * FRAME_SPACING_MS);
}

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  declareRainTheme();
  vi.resetModules();
  rafCallbacks = [];
  replies = [];
  FakeWorker.instances = [];
  FakeWorker.failOnConstruct = false;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafCallbacks.push(cb);
    return rafCallbacks.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    rafCallbacks.splice(handle - 1, 1);
  });
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
    cb();
    return 1;
  });
  vi.stubGlobal('cancelIdleCallback', vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(CANVAS_RECT);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  clearRainTheme();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen');
});

class TextRendering2D {
  get textRendering() {
    return 'auto';
  }
}

function enableWorkerSupport(offscreen: object) {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('OffscreenCanvasRenderingContext2D', TextRendering2D);
  const transfer = vi.fn(() => offscreen);
  Object.defineProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen', {
    configurable: true,
    value: transfer,
  });
  return transfer;
}

const TUNABLES = {
  fontSize: FONT_SIZE,
  speed: SPEED,
  headColor: undefined,
  bodyColor: undefined,
  tailFade: undefined,
};

function initMessage(canvas: object): RainWorkerMessage {
  return {
    type: 'init',
    canvas: canvas as OffscreenCanvas,
    dpr: 1,
    rate: 1,
    baseTickMs: CRT_BASE_TICK_MS,
    font: rainFont(FONT_SIZE),
    tunables: TUNABLES,
  };
}

async function startWorkerEntry() {
  let listener: ((event: MessageEvent<RainWorkerMessage>) => void) | undefined;
  vi.stubGlobal('self', {
    requestAnimationFrame: (cb: FrameRequestCallback) => requestAnimationFrame(cb),
    cancelAnimationFrame: (handle: number) => cancelAnimationFrame(handle),
    postMessage: (message: unknown) => replies.push(message),
    addEventListener: (_type: string, next: typeof listener) => {
      listener = next;
    },
  });
  await import('./rain.worker');
  return (message: RainWorkerMessage) => listener?.(new MessageEvent('message', { data: message }));
}

async function mountRain() {
  const { MatrixRain } = await import('./MatrixRain.client');
  mounted = await mountClient(createElement(MatrixRain, { fontSize: FONT_SIZE, speed: SPEED }));
}

describe('rain worker host', () => {
  it('draws exactly the calls the main-thread rain draws for the same frames', async () => {
    const mainRecorder = makeRecordingCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mainRecorder.ctx as unknown as CanvasRenderingContext2D,
    );
    await mountRain();
    await act(async () => pump(FRAMES));
    mounted?.unmount();
    mounted = undefined;

    rafCallbacks = [];
    const handle = await startWorkerEntry();
    const workerRecorder = makeRecordingCtx();
    const offscreen = makeOffscreen(workerRecorder);
    const { readRainPalette } = await import('./rain-tokens');
    handle(initMessage(offscreen));
    const initCalls = workerRecorder.calls.length;
    handle({
      type: 'resize',
      width: CANVAS_RECT.width,
      height: CANVAS_RECT.height,
      font: rainFont(FONT_SIZE),
      palette: readRainPalette(getComputedStyle(document.documentElement)),
    });
    handle({ type: 'run', open: true });
    pump(FRAMES);

    expect(offscreen.getContext, 'the worker keeps the CPU raster path').toHaveBeenCalledWith(
      '2d',
      { willReadFrequently: true },
    );
    expect(workerRecorder.calls.length).toBeGreaterThan(0);
    expect(
      workerRecorder.calls.slice(initCalls),
      'the worker must issue the same canvas calls as the main-thread rain',
    ).toEqual(mainRecorder.calls);
    expect(
      Reflect.get(workerRecorder.ctx, 'textRendering'),
      'a worker context rasterizes auto text differently from the main thread; geometricPrecision matches it',
    ).toBe('geometricPrecision');
    expect(Reflect.get(mainRecorder.ctx, 'textRendering')).toBeUndefined();
    expect(replies, 'the worker reports its glyph width for the font identity check').toEqual([
      { type: 'glyphWidth', width: 10 * GLYPH_ADVANCE },
    ]);
    expect(offscreen.width).toBe(CANVAS_RECT.width);
    expect(offscreen.height).toBe(CANVAS_RECT.height);
  });

  it('stops drawing when the run gate closes and repaints black on clear', async () => {
    const handle = await startWorkerEntry();
    const recorder = makeRecordingCtx();
    handle(initMessage(makeOffscreen(recorder)));
    const palette = {
      head: '#0f0',
      body: '#080',
      canvasBlack: '#000',
      tailFade: 'rgba(0,0,0,0.1)',
    };
    handle({ type: 'resize', width: 400, height: 300, font: rainFont(FONT_SIZE), palette });
    handle({ type: 'run', open: true });
    pump(2);
    handle({ type: 'run', open: false });
    expect(rafCallbacks, 'closing the gate cancels the pending frame').toHaveLength(0);
    const before = recorder.calls.length;
    handle({ type: 'clear' });
    expect(recorder.calls.slice(before)).toEqual([
      ['fillStyle', '#000'],
      ['fillRect', 0, 0, 400, 300],
    ]);
  });

  it('follows a forwarded governor rate', async () => {
    const handle = await startWorkerEntry();
    const recorder = makeRecordingCtx();
    handle(initMessage(makeOffscreen(recorder)));
    const palette = {
      head: '#0f0',
      body: '#080',
      canvasBlack: '#000',
      tailFade: 'rgba(0,0,0,0.1)',
    };
    handle({ type: 'resize', width: 400, height: 300, font: rainFont(FONT_SIZE), palette });
    handle({ type: 'rate', rate: 4 });
    handle({ type: 'run', open: true });
    pump(16);
    const ticks = recorder.calls.filter((c) => c[0] === 'fillText').length / (25 * 2);
    expect(ticks, 'the tick interval scales with the forwarded multiplier').toBe(4);
  });
});

describe('MatrixRain on the worker path', () => {
  it('transfers the canvas and never draws on the main thread', async () => {
    const offscreen = makeOffscreen(makeRecordingCtx());
    const transfer = enableWorkerSupport(offscreen);
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    await mountRain();

    expect(transfer).toHaveBeenCalledTimes(1);
    expect(getContext, 'no main-thread 2D context on the worker path').not.toHaveBeenCalled();
    const worker = FakeWorker.instances[0];
    expect(worker?.options).toEqual({ type: 'module' });
    expect(worker?.types()).toEqual(['init', 'resize', 'run']);
    expect(worker?.transfers[0]).toEqual([offscreen]);
    expect(worker?.messages[1]).toMatchObject({ type: 'resize', width: 400, height: 300 });
    expect(worker?.messages[2]).toEqual({ type: 'run', open: true });
    expect(rafCallbacks, 'the main thread runs no rain frame loop').toHaveLength(0);
  });

  it('forwards the MOTION switch as a run gate and a black repaint', async () => {
    enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    await mountRain();
    const worker = FakeWorker.instances[0];
    await act(async () => {
      window.dispatchEvent(new CustomEvent(MOTION_CHANGE_EVENT, { detail: { on: false } }));
    });
    expect(worker?.messages.slice(-2)).toEqual([{ type: 'run', open: false }, { type: 'clear' }]);
    await act(async () => {
      window.dispatchEvent(new CustomEvent(MOTION_CHANGE_EVENT, { detail: { on: true } }));
    });
    expect(worker?.messages.at(-1)).toEqual({ type: 'run', open: true });
  });

  it('forwards the frame governor multiplier to the worker', async () => {
    enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    const { acquireFrameGovernor } = await import('@/lib/frame-governor');
    const release = acquireFrameGovernor();
    await mountRain();
    const worker = FakeWorker.instances[0];
    expect(worker?.messages[0]).toMatchObject({ type: 'init', rate: 1 });
    await act(async () => {
      for (let ts = 0; ts < 60 * SECOND_MS; ts += OVERLOADED_FRAME_MS) {
        const pending = rafCallbacks.splice(0);
        for (const cb of pending) cb(ts);
      }
    });
    const rates = worker?.messages.filter((m) => m.type === 'rate') ?? [];
    expect(rates.length, 'a governor level change reaches the worker').toBeGreaterThan(0);
    expect(rates.at(-1)).not.toEqual({ type: 'rate', rate: 1 });
    await act(async () => release());
    expect(worker?.messages.at(-1), 'a released governor returns the worker to full rate').toEqual({
      type: 'rate',
      rate: 1,
    });
  });

  it('terminates the worker on unmount', async () => {
    enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    await mountRain();
    mounted?.unmount();
    mounted = undefined;
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
  });

  it('stays on the main thread when the browser refuses a module worker', async () => {
    const transfer = enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    FakeWorker.failOnConstruct = true;
    const recorder = makeRecordingCtx();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(recorder.ctx as unknown as CanvasRenderingContext2D);
    await mountRain();
    expect(transfer, 'a refused worker must leave the canvas untransferred').not.toHaveBeenCalled();
    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
    await act(async () => pump(2));
    expect(recorder.calls.some((c) => c[0] === 'fillText')).toBe(true);
  });

  it('remounts a fresh canvas on the main thread when the worker fails to load', async () => {
    const transfer = enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    const recorder = makeRecordingCtx();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(recorder.ctx as unknown as CanvasRenderingContext2D);
    await mountRain();
    const first = mounted?.container.querySelector('canvas');
    const worker = FakeWorker.instances[0];
    await act(async () => {
      worker?.listeners.get('error')?.(new Event('error'));
    });
    expect(worker?.terminated).toBe(true);
    const second = mounted?.container.querySelector('canvas');
    expect(second, 'a transferred canvas cannot draw again, so it is replaced').not.toBe(first);
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
  });

  it('keeps the main-thread path when OffscreenCanvas 2D is missing', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const recorder = makeRecordingCtx();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(recorder.ctx as unknown as CanvasRenderingContext2D);
    await mountRain();
    expect(FakeWorker.instances).toHaveLength(0);
    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
  });

  it('remounts on the main thread when the worker resolves a different rain font', async () => {
    enableWorkerSupport(makeOffscreen(makeRecordingCtx()));
    const recorder = makeRecordingCtx();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(recorder.ctx as unknown as CanvasRenderingContext2D);
    await mountRain();
    const worker = FakeWorker.instances[0];
    const reply = (width: number) =>
      worker?.listeners.get('message')?.(
        new MessageEvent('message', { data: { type: 'glyphWidth', width } }),
      );
    await act(async () => reply(10 * GLYPH_ADVANCE));
    expect(worker?.terminated, 'a matching width keeps the worker').toBe(false);
    await act(async () => reply(10 * GLYPH_ADVANCE + 1));
    expect(worker?.terminated).toBe(true);
    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
  });
});
