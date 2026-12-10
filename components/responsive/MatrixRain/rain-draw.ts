import { CRT_BASE_TICK_MS } from '@/lib/crt-effect-stepper';
import { type RainPalette, rainFont } from './rain-tokens';
import { scaleTailFade } from './tail-fade';

export type RainTunables = {
  fontSize: number;
  speed: number;
  headColor: string | undefined;
  bodyColor: string | undefined;
  tailFade: string | undefined;
};

export type RainWorkerMessage =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; rate: number; tunables: RainTunables }
  | { type: 'resize'; width: number; height: number; palette: RainPalette }
  | { type: 'tunables'; tunables: RainTunables }
  | { type: 'rate'; rate: number }
  | { type: 'run'; open: boolean }
  | { type: 'clear' };

export type RainWorkerReply = { type: 'glyphWidth'; width: number };

export const RAIN_CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = { willReadFrequently: true };
const WORKER_TEXT_RENDERING: CanvasTextRendering = 'geometricPrecision';

export const RAIN_GLYPHS = '0123456789';
const DIGITS = RAIN_GLYPHS.split('');
const RESPAWN_THRESHOLD = 0.975;
const RESPAWN_RANGE = 6;

type RainSurface = { width: number; height: number };
type RainContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function createRainDraw(
  surface: RainSurface,
  ctx: RainContext,
  textRendering?: CanvasTextRendering,
) {
  let columns = 0;
  let drops: number[] = [];
  let last = 0;
  let w = 0;
  let h = 0;

  function clear(color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  }

  return {
    clear,
    restart() {
      last = 0;
    },
    resize(width: number, height: number, dpr: number, fontSize: number, canvasBlack: string) {
      w = width;
      h = height;
      surface.width = Math.max(1, Math.floor(w * dpr));
      surface.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = rainFont(fontSize);
      if (textRendering) ctx.textRendering = textRendering;
      const newCols = Math.ceil(w / fontSize);
      const old = drops;
      drops = new Array(newCols);
      for (let i = 0; i < newCols; i++) {
        drops[i] =
          typeof old[i] === 'number' ? (old[i] as number) : -Math.random() * (h / fontSize);
      }
      columns = newCols;
      clear(canvasBlack);
    },
    tick(ts: number, rate: number, tunables: RainTunables, palette: () => RainPalette) {
      if (ts - last < CRT_BASE_TICK_MS * rate) return;
      last = ts;
      const { fontSize: fs, speed: spd } = tunables;
      const colors = palette();
      const head = tunables.headColor ?? colors.head;
      const body = tunables.bodyColor ?? colors.body;
      const tail = tunables.tailFade ?? colors.tailFade;
      ctx.fillStyle = scaleTailFade(tail, rate);
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < columns; i++) {
        const y = (drops[i] ?? 0) * fs;
        const ch = DIGITS[(Math.random() * DIGITS.length) | 0] ?? '0';
        ctx.fillStyle = head;
        ctx.fillText(ch, i * fs, y);
        ctx.fillStyle = body;
        ctx.fillText(ch, i * fs, y - fs);
        if (y > h && Math.random() > RESPAWN_THRESHOLD) drops[i] = -Math.random() * RESPAWN_RANGE;
        drops[i] = (drops[i] ?? 0) + spd * rate;
      }
    },
  };
}

type FrameScope = {
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(handle: number): void;
};

type WorkerState = {
  draw: ReturnType<typeof createRainDraw>;
  dpr: number;
  rate: number;
  tunables: RainTunables;
  palette: RainPalette | undefined;
};

export function createRainWorkerHost(scope: FrameScope, reply: (message: RainWorkerReply) => void) {
  let state: WorkerState | undefined;
  let running = false;
  let raf = 0;

  function frame(ts: number) {
    if (!running || !state?.palette) return;
    const { palette } = state;
    state.draw.tick(ts, state.rate, state.tunables, () => palette);
    raf = scope.requestAnimationFrame(frame);
  }

  return function handle(message: RainWorkerMessage) {
    if (message.type === 'init') {
      const ctx = message.canvas.getContext('2d', RAIN_CONTEXT_OPTIONS);
      if (!ctx) return;
      state = {
        draw: createRainDraw(message.canvas, ctx, WORKER_TEXT_RENDERING),
        dpr: message.dpr,
        rate: message.rate,
        tunables: message.tunables,
        palette: undefined,
      };
      ctx.font = rainFont(message.tunables.fontSize);
      ctx.textRendering = WORKER_TEXT_RENDERING;
      reply({ type: 'glyphWidth', width: ctx.measureText(RAIN_GLYPHS).width });
      return;
    }
    if (!state) return;
    switch (message.type) {
      case 'resize':
        state.palette = message.palette;
        state.draw.resize(
          message.width,
          message.height,
          state.dpr,
          state.tunables.fontSize,
          message.palette.canvasBlack,
        );
        return;
      case 'tunables':
        state.tunables = message.tunables;
        return;
      case 'rate':
        state.rate = message.rate;
        return;
      case 'clear':
        if (state.palette) state.draw.clear(state.palette.canvasBlack);
        return;
      case 'run':
        running = message.open;
        scope.cancelAnimationFrame(raf);
        if (running) {
          state.draw.restart();
          raf = scope.requestAnimationFrame(frame);
        }
        return;
    }
  };
}
