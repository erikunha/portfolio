const FRAME_MS = 32;
const STEP = 0.033;
const DPR_CAP = 2;
const CYCLE = 2.6;
const FALLING = 1.8;
const PACE = 12;
const PACES = 5;
const ENTRY = 7;
const GAP = 4;
const GAPS = 11;
const GAP_SPREAD = 20;
const HOLD = 0.8;
const DIM = 0.68;
const BRIGHTNESS = 0.32;
const DIGITS = 10;
const HASH_COLUMN = 7;
const HASH_ROW = 13;
const HASH_LAP = 3;
const LAST_FROM = 0.66;
const LAST_MIDDLE = 0.83;
const SINK_EASE = 4;
const SINK = 0.13;
const LEAN = 0.09;
const BASELINE = 0.86;
const SKY_HEADSTART = 40;
const SKY_PACE = 6;
const SKY_PACES = 7;
const SKY_PERIOD = 30;
const SKY_SCATTER = 17;
const SKY_TAIL = 13;
const SKY_ALPHA = 0.17;
const SKY_FAINT = 0.02;
const DRY = 8;
const EASE = 50;
const HALF_WATER = 430;
const BANK = 30;
const WHOLE_DEEP = 1.47;
const BROKEN_DEEP = 1.24;
const REFLECTION = 0.45;
const REFLECTION_ALPHA = 0.28;
const SWAY_PACE = 1.4;
const SWAY_WAVE = 20;
const SWAY = 5;
const LINE_DROP = 2;
const LINE_ALPHA = 0.6;
const MIDDLE = 0.5;
const RIPPLES = 3;
const RIPPLE_PACE = 1.1;
const RIPPLE_SCATTER = 0.37;
const RIPPLE_GROWTH = 16;
const DASH = 8;
const { max, min, floor } = Math;

type Context = CanvasRenderingContext2D;
let g: Context;
let canvas: HTMLCanvasElement;
let t = 0;
let broken = false;
let grid: string[] = [];
let dry: number[][] = [];
let W = 0;
let H = 0;
let x0 = 0;
let y0 = 0;
let NW = 0;
let NH = 0;
let w = 0;
let h = 0;
let L = 0;
let half = 0;
let green = '';

function drawNumber(d: number) {
  const cols = (grid[0] as string).length;
  const bright = getComputedStyle(canvas).color;
  const gone = 1 - Math.exp(-t / SINK_EASE);
  const deep = broken ? NH / 2 : NH;
  const mirror = L + (deep + y0) * REFLECTION;
  for (let i = 0; i < cols * grid.length; i++) {
    const x = i % cols;
    const r = floor(i / cols);
    const pace = PACE + (x % PACES) * 2;
    const q = t * pace - r - ((x * ENTRY) % PACES);
    if ((grid[r] as string)[x] === ' ' || q < 0) continue;
    const period = grid.length + GAP + ((x * GAPS) % GAP_SPREAD);
    const since = q % period;
    const sunk = broken && x > cols * LAST_FROM ? gone : 0;
    const glyph = (x * HASH_COLUMN + r * HASH_ROW + floor(q / period) * HASH_LAP) % DIGITS;
    const px = x0 + x * w + w / ENTRY - (r - grid.length / 2) * h * sunk * LEAN;
    const py = y0 + (r + BASELINE) * h + sunk * (NH * SINK + (x * w - NW * LAST_MIDDLE) * LEAN);
    const alpha = DIM + BRIGHTNESS * max(0, 1 - (since / pace) * HOLD);
    g.fillStyle = since < 1 ? bright : green;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.globalAlpha = alpha;
    g.fillText(glyph as never, px, py);
    if (r * h >= deep) continue;
    const sway = broken ? 0 : Math.sin(t * SWAY_PACE + (r * h) / SWAY_WAVE) * SWAY;
    g.setTransform(d, 0, 0, -REFLECTION * d, sway * d, mirror * d);
    g.globalAlpha = alpha * REFLECTION_ALPHA;
    g.fillText(glyph as never, px, py);
  }
  g.setTransform(d, 0, 0, d, 0, 0);
}

function drawSky() {
  g.fillStyle = green;
  for (let px = (x0 % w) - w, x = 0; px < W; px += w, x++) {
    const pace = SKY_PACE + ((x * HASH_ROW) % SKY_PACES);
    const start = (t + SKY_HEADSTART) * pace + ((x * x * SKY_SCATTER) % SKY_PERIOD);
    for (let r = 0; r * h < H; r++) {
      const since = (start - r) % SKY_PERIOD;
      if (since > SKY_TAIL) continue;
      let room = 1;
      for (const [l, u, e, f] of dry as [number, number, number, number][]) {
        const gap = Math.hypot(max(l - px - w, 0, px - e), max(u - r * h, 0, r * h - h - f));
        room = min(room, (gap - DRY) / EASE);
      }
      const a = SKY_ALPHA * (1 - since / SKY_TAIL) * room;
      if (a <= SKY_FAINT) continue;
      g.globalAlpha = a;
      g.fillText(((x * HASH_COLUMN + r * r * HASH_LAP) % DIGITS) as never, px, r * h);
    }
  }
}

function drawWater() {
  const fade = g.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
  fade.addColorStop(0, 'transparent');
  fade.addColorStop(MIDDLE, green);
  fade.addColorStop(1, 'transparent');
  g.globalAlpha = LINE_ALPHA;
  g.fillStyle = fade;
  g.fillRect(W / 2 - half, L, half * 2, 1);
  g.fillStyle = green;
  for (let j = 0; j < RIPPLES && !broken; j++) {
    const age = t * RIPPLE_PACE + j / RIPPLES;
    const spot = (floor(age) * RIPPLE_SCATTER + j / RIPPLES) % 1;
    const x = W / 2 + (spot * 2 - 1) * (half - BANK);
    const far = RIPPLE_GROWTH * (age % 1) + DASH;
    g.globalAlpha = 1 - (age % 1);
    g.fillRect(x - far - DASH, L, DASH, 1);
    g.fillRect(x + far, L, DASH, 1);
  }
}

function paint(pre: Element) {
  const b = canvas.getBoundingClientRect();
  const d = min(devicePixelRatio, DPR_CAP);
  const p = pre.getBoundingClientRect();
  W = b.width;
  H = b.height;
  x0 = p.x - b.x;
  y0 = p.y - b.y;
  NW = p.width;
  NH = p.height;
  const right = x0 + NW;
  const bottom = y0 + NH;
  grid = (pre.textContent as string).split('\n');
  w = NW / (grid[0] as string).length;
  h = NH / grid.length;
  L = bottom + LINE_DROP;
  half = min(HALF_WATER, W / 2);
  const deep = y0 + NH * (broken ? BROKEN_DEEP : WHOLE_DEEP);
  dry = [
    [x0, y0, right, deep],
    [W / 2 - half + BANK, bottom, W / 2 + half - BANK, deep],
  ];
  for (const e of (canvas.closest('main') as Element).querySelectorAll('[data-dry]')) {
    const range = document.createRange();
    range.selectNodeContents(e);
    for (const q of range.getClientRects()) {
      dry.push([q.x - b.x, q.y - b.y, q.right - b.x, q.bottom - b.y]);
    }
  }
  const style = getComputedStyle(pre);
  green = style.color;
  canvas.width = W * d;
  canvas.height = H * d;
  g.font = `700 ${h + 1}px ${style.fontFamily}`;
  drawNumber(d);
  drawSky();
  drawWater();
}

export function startWater(target: HTMLCanvasElement, unwell: boolean): () => void {
  const wrap = target.parentElement as HTMLElement;
  const context = target.getContext('2d');
  if (!target.closest('main') || !context) return () => undefined;
  let clock = 0;
  let ran = 0;
  let last = 0;
  let id = 0;
  const loop = (now: number) => {
    id = requestAnimationFrame(loop);
    const pre = [...wrap.querySelectorAll('span')].find((e) => e.getClientRects()[0]);
    const view = target.getBoundingClientRect();
    if (now - last <= FRAME_MS || document.hidden || !pre) return;
    if (view.bottom < 0 || view.top > innerHeight) return;
    last = now;
    clock += STEP;
    if (!unwell || clock % CYCLE < FALLING) ran += STEP;
    g = context;
    canvas = target;
    broken = unwell;
    t = ran;
    paint(pre);
    wrap.dataset.drawing = '';
  };
  id = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(id);
    delete wrap.dataset.drawing;
    g = canvas = null as never;
  };
}
