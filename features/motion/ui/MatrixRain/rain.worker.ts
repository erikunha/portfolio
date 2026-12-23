import {
  createRainDraw,
  RAIN_CONTEXT_OPTIONS,
  RAIN_GLYPHS,
  type RainTunables,
  type RainWorkerMessage,
  type RainWorkerReply,
} from './rain-draw';
import type { RainPalette } from './rain-tokens';

const WORKER_TEXT_RENDERING: CanvasTextRendering = 'geometricPrecision';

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

function initState(
  message: Extract<RainWorkerMessage, { type: 'init' }>,
  reply: (message: RainWorkerReply) => void,
): WorkerState | undefined {
  const ctx = message.canvas.getContext('2d', RAIN_CONTEXT_OPTIONS);
  if (!ctx) return undefined;
  const state: WorkerState = {
    draw: createRainDraw(message.canvas, ctx, {
      baseTickMs: message.baseTickMs,
      textRendering: WORKER_TEXT_RENDERING,
    }),
    dpr: message.dpr,
    rate: message.rate,
    tunables: message.tunables,
    palette: undefined,
  };
  ctx.font = message.font;
  ctx.textRendering = WORKER_TEXT_RENDERING;
  reply({ type: 'glyphWidth', width: ctx.measureText(RAIN_GLYPHS).width });
  return state;
}

function createRainWorkerHost(scope: FrameScope, reply: (message: RainWorkerReply) => void) {
  let state: WorkerState | undefined;
  let running = false;
  let raf = 0;

  function frame(ts: number) {
    if (!running || !state?.palette) return;
    const { palette } = state;
    state.draw.tick(ts, state.rate, state.tunables, () => palette);
    raf = scope.requestAnimationFrame(frame);
  }

  return function dispatch(message: RainWorkerMessage) {
    if (message.type === 'init') {
      state = initState(message, reply) ?? state;
      return;
    }
    if (!state) return;
    switch (message.type) {
      case 'resize':
        state.palette = message.palette;
        state.draw.resize({
          width: message.width,
          height: message.height,
          dpr: state.dpr,
          fontSize: state.tunables.fontSize,
          font: message.font,
          canvasBlack: message.palette.canvasBlack,
        });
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

const handle = createRainWorkerHost(self, (message) => self.postMessage(message));
self.addEventListener('message', (event: MessageEvent<RainWorkerMessage>) => handle(event.data));
