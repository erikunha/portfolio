'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { CRT_BASE_TICK_MS } from '@/lib/crt-effect-stepper';
import { SYSFAIL_END, SYSFAIL_START } from '@/lib/events';
import { getFrameGovernorTickMultiplier } from '@/lib/frame-governor';
import { readMotion } from '@/lib/motion';
import { subscribeMotion } from '@/lib/motion-change';
import { createRunGates } from '@/lib/run-gates';
import {
  RAIN_DESKTOP_PROFILE,
  type RainPalette,
  rainFont,
  rainTokensResolved,
  readRainPalette,
} from './rain-tokens';
import { scaleTailFade } from './tail-fade';

type RainTunables = {
  fontSize: number;
  speed: number;
  headColor: string | undefined;
  bodyColor: string | undefined;
  tailFade: string | undefined;
};

const DIGITS = '0123456789'.split('');
const RESIZE_DEBOUNCE_MS = 100;
const IDLE_TIMEOUT_MS = 2000;
const IDLE_FALLBACK_MS = 1000;
const TOKEN_RETRY_MS = 500;
const TOKEN_RETRY_LIMIT = 20;
const VIEW_THRESHOLD = 0.05;
const RESPAWN_THRESHOLD = 0.975;
const RESPAWN_RANGE = 6;

type RunGate = 'ready' | 'motion' | 'visible' | 'calm' | 'inView';
type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};
const MAX_BACKING_DPR = 1;
const RAIN_CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = { willReadFrequently: true };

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

  const tunablesRef = useRef<RainTunables>({
    fontSize,
    speed,
    headColor,
    bodyColor,
    tailFade,
  });
  useLayoutEffect(() => {
    tunablesRef.current = { fontSize, speed, headColor, bodyColor, tailFade };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', RAIN_CONTEXT_OPTIONS);
    if (!ctx) return;

    const canvasEl = canvas;
    const ctxEl = ctx;
    let cachedPalette: RainPalette | undefined;
    const palette = (): RainPalette => {
      cachedPalette ??= readRainPalette(getComputedStyle(document.documentElement));
      return cachedPalette;
    };

    const dpr = Math.min(window.devicePixelRatio || 1, MAX_BACKING_DPR);
    let columns = 0;
    let drops: number[] = [];
    let running = false;
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;

    function resize() {
      const { fontSize: fs } = tunablesRef.current;
      const r = canvasEl.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvasEl.width = Math.max(1, Math.floor(w * dpr));
      canvasEl.height = Math.max(1, Math.floor(h * dpr));
      ctxEl.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctxEl.font = rainFont(fs);
      const newCols = Math.ceil(w / fs);
      const old = drops;
      drops = new Array(newCols);
      for (let i = 0; i < newCols; i++) {
        drops[i] = typeof old[i] === 'number' ? (old[i] as number) : -Math.random() * (h / fs);
      }
      columns = newCols;
      ctxEl.fillStyle = palette().canvasBlack;
      ctxEl.fillRect(0, 0, w, h);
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

    function frame(ts: number) {
      if (!running) return;
      const rate = getFrameGovernorTickMultiplier();
      if (ts - last >= CRT_BASE_TICK_MS * rate) {
        last = ts;
        const { fontSize: fs, speed: spd } = tunablesRef.current;
        const colors = palette();
        const head = tunablesRef.current.headColor ?? colors.head;
        const body = tunablesRef.current.bodyColor ?? colors.body;
        const tail = tunablesRef.current.tailFade ?? colors.tailFade;
        ctxEl.fillStyle = scaleTailFade(tail, rate);
        ctxEl.fillRect(0, 0, w, h);
        for (let i = 0; i < columns; i++) {
          const y = (drops[i] ?? 0) * fs;
          const ch = DIGITS[(Math.random() * DIGITS.length) | 0] ?? '0';
          ctxEl.fillStyle = head;
          ctxEl.fillText(ch, i * fs, y);
          ctxEl.fillStyle = body;
          ctxEl.fillText(ch, i * fs, y - fs);
          if (y > h && Math.random() > RESPAWN_THRESHOLD) drops[i] = -Math.random() * RESPAWN_RANGE;
          drops[i] = (drops[i] ?? 0) + spd * rate;
        }
      }
      raf = requestAnimationFrame(frame);
    }

    const gates = createRunGates<RunGate>(
      {
        ready: false,
        motion: readMotion(),
        visible: !document.hidden,
        calm: true,
        inView: true,
      },
      (open) => {
        running = open;
        if (open) {
          last = 0;
          raf = requestAnimationFrame(frame);
        } else {
          cancelAnimationFrame(raf);
        }
      },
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
      if (!on && sized) {
        ctxEl.fillStyle = palette().canvasBlack;
        ctxEl.fillRect(0, 0, w, h);
      }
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
      running = false;
      cancelAnimationFrame(raf);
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
  }, [watchRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={className}
      style={{ ...style, display: 'block', width: '100%', height: '100%' }}
    />
  );
}
