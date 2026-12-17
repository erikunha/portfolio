'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getFrameGovernorTickMultiplier } from '@/features/motion/model/frame-governor-rate';
import { createRunGates } from '@/features/motion/model/run-gates';
import { CRT_BASE_TICK_MS } from '@/features/motion/ui/CRTOverlay/crt-effect-stepper';
import { SYSFAIL_END, SYSFAIL_START } from '@/lib/dom/events';
import { readMotion } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';
import {
  createRainDraw,
  RAIN_CONTEXT_OPTIONS,
  RAIN_GLYPHS,
  type RainTunables,
  type RainWorkerMessage,
  type RainWorkerReply,
} from './rain-draw';
import {
  RAIN_DESKTOP_PROFILE,
  type RainPalette,
  rainFont,
  rainTokensResolved,
  readRainPalette,
} from './rain-tokens';

const RESIZE_DEBOUNCE_MS = 100;
const IDLE_TIMEOUT_MS = 2000;
const IDLE_FALLBACK_MS = 1000;
const TOKEN_RETRY_MS = 500;
const TOKEN_RETRY_LIMIT = 20;
const VIEW_THRESHOLD = 0.05;
const TUNABLE_KEYS = ['fontSize', 'speed', 'headColor', 'bodyColor', 'tailFade'] as const;

type RunGate = 'ready' | 'motion' | 'visible' | 'calm' | 'inView';
type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};
const MAX_BACKING_DPR = 1;

type RainRenderer = {
  resize: (width: number, height: number) => void;
  run: (open: boolean) => void;
  clear: () => void;
  tunables: (next: RainTunables) => void;
  dispose: () => void;
};

type RendererSetup = {
  canvas: HTMLCanvasElement;
  dpr: number;
  tunables: { current: RainTunables };
  palette: () => RainPalette;
};

function mainThreadGlyphWidth(fontSize: number): number | undefined {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return undefined;
  ctx.font = rainFont(fontSize);
  return ctx.measureText(RAIN_GLYPHS).width;
}

const transferredCanvases = new WeakSet<HTMLCanvasElement>();

function supportsRainWorker(canvas: HTMLCanvasElement): boolean {
  return (
    typeof canvas.transferControlToOffscreen === 'function' &&
    typeof OffscreenCanvasRenderingContext2D === 'function' &&
    typeof Worker === 'function'
  );
}

function workerRenderer(
  { canvas, dpr, tunables, palette }: RendererSetup,
  onFail: () => void,
): RainRenderer | undefined {
  let worker: Worker;
  try {
    worker = new Worker(new URL('./rain.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return undefined;
  }
  const post = (message: RainWorkerMessage) => worker.postMessage(message);
  const offscreen = canvas.transferControlToOffscreen();
  transferredCanvases.add(canvas);
  const onError = (event: Event) => {
    event.preventDefault();
    onFail();
  };
  worker.addEventListener('error', onError);
  const onReply = (event: MessageEvent<RainWorkerReply>) => {
    if (event.data.width !== mainThreadGlyphWidth(tunables.current.fontSize)) onFail();
  };
  worker.addEventListener('message', onReply);
  let rate = getFrameGovernorTickMultiplier();
  const rateObserver = new MutationObserver(() => {
    const next = getFrameGovernorTickMultiplier();
    if (next === rate) return;
    rate = next;
    post({ type: 'rate', rate });
  });
  rateObserver.observe(document.documentElement, { attributes: true });
  const init: RainWorkerMessage = {
    type: 'init',
    canvas: offscreen,
    dpr,
    rate,
    baseTickMs: CRT_BASE_TICK_MS,
    font: rainFont(tunables.current.fontSize),
    tunables: tunables.current,
  };
  worker.postMessage(init, [offscreen]);
  return {
    resize: (width, height) =>
      post({
        type: 'resize',
        width,
        height,
        font: rainFont(tunables.current.fontSize),
        palette: palette(),
      }),
    run: (open) => post({ type: 'run', open }),
    clear: () => post({ type: 'clear' }),
    tunables: (next) => post({ type: 'tunables', tunables: next }),
    dispose() {
      rateObserver.disconnect();
      worker.removeEventListener('error', onError);
      worker.removeEventListener('message', onReply);
      worker.terminate();
    },
  };
}

function mainThreadRenderer({
  canvas,
  dpr,
  tunables,
  palette,
}: RendererSetup): RainRenderer | undefined {
  const ctx = canvas.getContext('2d', RAIN_CONTEXT_OPTIONS);
  if (!ctx) return undefined;
  const draw = createRainDraw(canvas, ctx, { baseTickMs: CRT_BASE_TICK_MS });
  let running = false;
  let raf = 0;

  function frame(ts: number) {
    if (!running) return;
    draw.tick(ts, getFrameGovernorTickMultiplier(), tunables.current, palette);
    raf = requestAnimationFrame(frame);
  }

  return {
    resize: (width, height) =>
      draw.resize(
        width,
        height,
        dpr,
        tunables.current.fontSize,
        rainFont(tunables.current.fontSize),
        palette().canvasBlack,
      ),
    run(open) {
      running = open;
      if (open) {
        draw.restart();
        raf = requestAnimationFrame(frame);
      } else {
        cancelAnimationFrame(raf);
      }
    },
    clear: () => draw.clear(palette().canvasBlack),
    tunables: () => undefined,
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
}

type RainCfg = {
  fontSize?: number;
  speed?: number;
  headColor?: string;
  bodyColor?: string;
  tailFade?: string;
  className?: string;
  style?: React.CSSProperties;
  watchRef?: React.RefObject<HTMLElement | null>;
};

export function MatrixRain({
  fontSize = RAIN_DESKTOP_PROFILE.fontSize,
  speed = RAIN_DESKTOP_PROFILE.speed,
  headColor,
  bodyColor,
  tailFade,
  className,
  style,
  watchRef,
}: RainCfg) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<RainRenderer | undefined>(undefined);
  const [canvasGeneration, setCanvasGeneration] = useState(0);
  const [mainThreadOnly, setMainThreadOnly] = useState(false);

  const tunablesRef = useRef<RainTunables>({
    fontSize,
    speed,
    headColor,
    bodyColor,
    tailFade,
  });
  useLayoutEffect(() => {
    const next = { fontSize, speed, headColor, bodyColor, tailFade };
    const changed = TUNABLE_KEYS.some((key) => next[key] !== tunablesRef.current[key]);
    tunablesRef.current = next;
    if (changed) rendererRef.current?.tunables(next);
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new canvasGeneration is a new canvas element, and only a rerun of this effect starts the rain on it
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    if (transferredCanvases.has(canvas)) {
      setCanvasGeneration((generation) => generation + 1);
      return;
    }

    let cachedPalette: RainPalette | undefined;
    const palette = (): RainPalette => {
      cachedPalette ??= readRainPalette(getComputedStyle(document.documentElement));
      return cachedPalette;
    };
    const setup: RendererSetup = {
      canvas,
      dpr: Math.min(window.devicePixelRatio || 1, MAX_BACKING_DPR),
      tunables: tunablesRef,
      palette,
    };
    const renderer =
      (!mainThreadOnly && supportsRainWorker(canvas)
        ? workerRenderer(setup, () => setMainThreadOnly(true))
        : undefined) ?? mainThreadRenderer(setup);
    if (!renderer) return;
    rendererRef.current = renderer;
    const canvasEl = canvas;

    function resize() {
      const r = canvasEl.getBoundingClientRect();
      renderer?.resize(r.width, r.height);
    }

    let sized = false;
    function size() {
      if (sized) return;
      sized = true;
      resize();
    }

    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    function debouncedResize() {
      if (!sized) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, RESIZE_DEBOUNCE_MS);
    }
    window.addEventListener('resize', debouncedResize, { passive: true });

    const gates = createRunGates<RunGate>(
      {
        ready: false,
        motion: readMotion(),
        visible: !document.hidden,
        calm: true,
        inView: true,
      },
      (open) => renderer.run(open),
    );
    let tokenTimer: ReturnType<typeof setTimeout> | undefined;
    function openWhenTokensResolve(attempt = 0) {
      if (rainTokensResolved(getComputedStyle(document.documentElement))) {
        setGate('ready', true);
        return;
      }
      if (attempt >= TOKEN_RETRY_LIMIT) return;
      tokenTimer = setTimeout(() => openWhenTokensResolve(attempt + 1), TOKEN_RETRY_MS);
    }
    function setGate(gate: RunGate, open: boolean) {
      if (gate === 'ready' && open) size();
      gates.set(gate, open);
    }

    const unsubscribeMotion = subscribeMotion((on) => {
      setGate('motion', on);
      if (!on && sized) renderer.clear();
    });
    const onVisibility = () => setGate('visible', !document.hidden);
    const onSysfailStart = () => setGate('calm', false);
    const onSysfailEnd = () => setGate('calm', true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(SYSFAIL_START, onSysfailStart);
    window.addEventListener(SYSFAIL_END, onSysfailEnd);

    let observer: IntersectionObserver | undefined;
    let idleHandle: number | undefined;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const target = watchRef?.current;
    if (watchRef) {
      if (target && 'IntersectionObserver' in window) {
        gates.set('inView', false);
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) setGate('inView', entry.isIntersecting);
          },
          { threshold: VIEW_THRESHOLD },
        );
        observer.observe(target);
      }
      openWhenTokensResolve();
    } else {
      const idleWindow = window as IdleWindow;
      const open = () => openWhenTokensResolve();
      if (typeof idleWindow.requestIdleCallback === 'function') {
        idleHandle = idleWindow.requestIdleCallback(open, { timeout: IDLE_TIMEOUT_MS });
      } else {
        idleTimer = setTimeout(open, IDLE_FALLBACK_MS);
      }
    }

    return () => {
      renderer.dispose();
      rendererRef.current = undefined;
      observer?.disconnect();
      if (idleHandle !== undefined) (window as IdleWindow).cancelIdleCallback?.(idleHandle);
      clearTimeout(idleTimer);
      clearTimeout(tokenTimer);
      clearTimeout(resizeTimer);
      unsubscribeMotion();
      window.removeEventListener('resize', debouncedResize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(SYSFAIL_START, onSysfailStart);
      window.removeEventListener(SYSFAIL_END, onSysfailEnd);
    };
  }, [watchRef, mainThreadOnly, canvasGeneration]);

  return (
    <canvas
      key={`${canvasGeneration}-${mainThreadOnly}`}
      ref={canvasRef}
      aria-hidden
      className={className}
      style={{ ...style, display: 'block', width: '100%', height: '100%' }}
    />
  );
}
