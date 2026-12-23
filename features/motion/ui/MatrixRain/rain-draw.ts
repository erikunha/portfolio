import type { RainPalette } from './rain-tokens';
import { scaleTailFade } from './tail-fade';

export type RainTunables = {
  fontSize: number;
  speed: number;
  headColor: string | undefined;
  bodyColor: string | undefined;
  tailFade: string | undefined;
};

export type RainWorkerMessage =
  | {
      type: 'init';
      canvas: OffscreenCanvas;
      dpr: number;
      rate: number;
      baseTickMs: number;
      font: string;
      tunables: RainTunables;
    }
  | { type: 'resize'; width: number; height: number; font: string; palette: RainPalette }
  | { type: 'tunables'; tunables: RainTunables }
  | { type: 'rate'; rate: number }
  | { type: 'run'; open: boolean }
  | { type: 'clear' };

export type RainWorkerReply = { type: 'glyphWidth'; width: number };

export const RAIN_CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = { willReadFrequently: true };

export type RainDrawOptions = { baseTickMs: number; textRendering?: CanvasTextRendering };

export const RAIN_GLYPHS = '0123456789';
const DIGITS = RAIN_GLYPHS.split('');
const RESPAWN_THRESHOLD = 0.975;
const RESPAWN_RANGE = 6;

type RainSurface = { width: number; height: number };
type RainContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type RainSize = {
  width: number;
  height: number;
  dpr: number;
  fontSize: number;
  font: string;
  canvasBlack: string;
};

function seedDrops(previous: number[], columns: number, rows: number): number[] {
  const drops = new Array<number>(columns);
  for (let i = 0; i < columns; i++) {
    drops[i] = typeof previous[i] === 'number' ? (previous[i] as number) : -Math.random() * rows;
  }
  return drops;
}

function sizeSurface(surface: RainSurface, width: number, height: number, dpr: number) {
  surface.width = Math.max(1, Math.floor(width * dpr));
  surface.height = Math.max(1, Math.floor(height * dpr));
}

type RainStroke = {
  head: string;
  body: string;
  fontSize: number;
  step: number;
  height: number;
};

function paintColumns(ctx: RainContext, drops: number[], columns: number, stroke: RainStroke) {
  const { head, body, fontSize, step, height } = stroke;
  for (let i = 0; i < columns; i++) {
    const y = (drops[i] ?? 0) * fontSize;
    const ch = DIGITS[(Math.random() * DIGITS.length) | 0] ?? '0';
    ctx.fillStyle = head;
    ctx.fillText(ch, i * fontSize, y);
    ctx.fillStyle = body;
    ctx.fillText(ch, i * fontSize, y - fontSize);
    if (y > height && Math.random() > RESPAWN_THRESHOLD) drops[i] = -Math.random() * RESPAWN_RANGE;
    drops[i] = (drops[i] ?? 0) + step;
  }
}

export function createRainDraw(
  surface: RainSurface,
  ctx: RainContext,
  { baseTickMs, textRendering }: RainDrawOptions,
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
    resize({ width, height, dpr, fontSize, font, canvasBlack }: RainSize) {
      w = width;
      h = height;
      sizeSurface(surface, w, h, dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = font;
      if (textRendering) ctx.textRendering = textRendering;
      const newCols = Math.ceil(w / fontSize);
      drops = seedDrops(drops, newCols, h / fontSize);
      columns = newCols;
      clear(canvasBlack);
    },
    tick(ts: number, rate: number, tunables: RainTunables, palette: () => RainPalette) {
      if (ts - last < baseTickMs * rate) return;
      last = ts;
      const { fontSize: fs, speed: spd } = tunables;
      const colors = palette();
      const head = tunables.headColor ?? colors.head;
      const body = tunables.bodyColor ?? colors.body;
      const tail = tunables.tailFade ?? colors.tailFade;
      ctx.fillStyle = scaleTailFade(tail, rate);
      ctx.fillRect(0, 0, w, h);
      paintColumns(ctx, drops, columns, { head, body, fontSize: fs, step: spd * rate, height: h });
    },
  };
}
