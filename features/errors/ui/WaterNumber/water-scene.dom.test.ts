import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { numberRows, ZERO } from './number-rows';
import { startWater } from './water-scene.client';

type Glyph = { x: number; y: number; alpha: number; mirrored: number | undefined };
type Box = { left: number; top: number; width: number; height: number };

const WORDS: Box = { left: 340, top: 500, width: 600, height: 50 };
const NUMBER: Box = { left: 346, top: 40, width: 588, height: 266 };
const CLEARANCE = 8;
const FRAME_MS = 40;

let glyphs: Glyph[] = [];
let lines: number[] = [];
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
let now = 0;
let main: HTMLElement;
let wrapper: HTMLElement;
let canvas: HTMLCanvasElement;
let size = { width: 1280, height: 800 };
let words = WORDS;
let stop: (() => void) | undefined;

function fakeContext(canvas: HTMLCanvasElement) {
  let flip = 1;
  let drop = 0;
  return {
    canvas,
    globalAlpha: 1,
    fillStyle: '',
    font: '',
    fillText(_text: unknown, x: number, y: number) {
      const mirrored = flip < 0 ? (flip * y + drop) / 2 : undefined;
      glyphs.push({ x, y, alpha: this.globalAlpha, mirrored });
    },
    fillRect(_x: number, y: number, width: number, height: number) {
      if (height === 1 && width > 100) lines.push(y);
    },
    setTransform(_a: number, _b: number, _c: number, d: number, _e: number, f: number) {
      flip = d;
      drop = f;
    },
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
}

function rect({ left, top, width, height }: Box): DOMRect {
  return new DOMRect(left, top, width, height);
}

function frame(count = 1) {
  for (let i = 0; i < count; i++) {
    const due = [...frames.values()];
    frames = new Map();
    now += FRAME_MS;
    for (const run of due) run(now);
  }
}

function redrawn() {
  glyphs = [];
  lines = [];
  frame();
  return glyphs;
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
}

function start(broken = false) {
  stop = startWater(canvas, broken);
  frame();
}

beforeEach(() => {
  let seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  });
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(++nextFrame, run);
    return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('devicePixelRatio', 3);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return fakeContext(this) as unknown as CanvasRenderingContext2D;
  } as never);

  main = document.createElement('main');
  wrapper = document.createElement('div');
  const pre = document.createElement('pre');
  const wide = document.createElement('span');
  const narrow = document.createElement('span');
  canvas = document.createElement('canvas');
  const heading = document.createElement('h1');
  heading.dataset.dry = '';
  heading.textContent = 'words';
  wide.textContent = numberRows([ZERO, ZERO, ZERO], false);
  narrow.textContent = numberRows([ZERO, ZERO, ZERO], true);
  pre.append(wide, narrow);
  wrapper.append(pre, canvas);
  main.append(wrapper, heading);
  document.body.append(main);
  vi.spyOn(wide, 'getClientRects').mockReturnValue([rect(NUMBER)] as unknown as DOMRectList);
  vi.spyOn(wide, 'getBoundingClientRect').mockImplementation(() => rect(NUMBER));
  vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() =>
    rect({ left: 0, top: 0, ...size }),
  );
  Range.prototype.getClientRects = () => [rect(words)] as unknown as DOMRectList;
});

afterEach(() => {
  stop?.();
  stop = undefined;
  main.remove();
  setHidden(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, 'getClientRects');
  glyphs = [];
  frames = new Map();
  size = { width: 1280, height: 800 };
  words = WORDS;
});

const inNumber = (glyph: Glyph) =>
  glyph.mirrored === undefined &&
  glyph.x >= NUMBER.left &&
  glyph.x <= NUMBER.left + NUMBER.width &&
  glyph.y > NUMBER.top &&
  glyph.y <= NUMBER.top + NUMBER.height;

const inSky = (all: Glyph[]) =>
  all.filter((glyph) => !inNumber(glyph) && glyph.mirrored === undefined && glyph.alpha < 0.2);

const closest = (all: Glyph[], box: Box) =>
  all.reduce((least, glyph) => Math.min(least, distance(glyph, box)), Number.POSITIVE_INFINITY);

const distance = (glyph: Glyph, box: Box) => {
  const cellWidth = 12;
  const cellHeight = 14;
  return Math.hypot(
    Math.max(box.left - glyph.x - cellWidth, 0, glyph.x - box.left - box.width),
    Math.max(box.top - glyph.y, 0, glyph.y - cellHeight - box.top - box.height),
  );
};

describe('the water scene', () => {
  it('hides the resting digits only once it has drawn, and gives them back when stopped', () => {
    const stopNow = startWater(canvas, false);
    expect(wrapper).not.toHaveAttribute('data-drawing');

    frame();
    expect(wrapper).toHaveAttribute('data-drawing');

    stopNow();
    expect(wrapper).not.toHaveAttribute('data-drawing');
  });

  it('draws nothing when it is stopped before the first frame', () => {
    startWater(canvas, false)();
    frame();

    expect(wrapper).not.toHaveAttribute('data-drawing');
    expect(glyphs).toEqual([]);
  });

  it('waits without drawing while the number is not laid out', () => {
    for (const element of Array.from(main.getElementsByTagName('span'))) {
      vi.spyOn(element, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
    }
    start();

    expect(glyphs).toEqual([]);
    expect(frames.size).toBe(1);
  });
});

describe('the rain of the water scene', () => {
  it('rains digits into the number and around it', () => {
    start();
    frame(60);
    const drawn = redrawn();

    expect(drawn.filter(inNumber).length).toBeGreaterThan(100);
    expect(inSky(drawn).length).toBeGreaterThan(100);
  });

  it('reflects the number upside down under the waterline', () => {
    start();
    frame(60);
    const mirrored = redrawn().flatMap((g) => g.mirrored ?? []);

    expect(mirrored.length).toBeGreaterThan(100);
    expect(Math.min(...mirrored)).toBeGreaterThan(NUMBER.top + NUMBER.height + 2);
    expect(Math.max(...mirrored)).toBeLessThan(WORDS.top);
  });

  it('keeps every digit clear of the words', () => {
    start();
    const all: Glyph[] = [];
    for (let i = 0; i < 200; i++) all.push(...inSky(redrawn()));

    expect(all.length).toBeGreaterThan(0);
    expect(closest(all, WORDS)).toBeGreaterThan(CLEARANCE);
  });

  it('moves the dry area when the words move', () => {
    start();
    words = { ...WORDS, top: 620 };
    frame(40);
    const all: Glyph[] = [];
    for (let i = 0; i < 100; i++) all.push(...inSky(redrawn()));

    expect(all.length).toBeGreaterThan(0);
    expect(closest(all, words)).toBeGreaterThan(CLEARANCE);
  });
});

describe('the size of the water scene', () => {
  it('caps the backing store at twice the size of main', () => {
    start();

    expect([canvas.width, canvas.height]).toEqual([2560, 1600]);
  });

  it('rebuilds on the next frame when main changes size', () => {
    start();
    size = { width: 390, height: 700 };
    frame();

    expect([canvas.width, canvas.height]).toEqual([780, 1400]);
  });

  it('lays one waterline right under the number', () => {
    start();
    redrawn();

    expect(lines).toEqual([NUMBER.top + NUMBER.height + 2]);
  });

  it('neither draws nor moves while the page is hidden', () => {
    start();
    setHidden(true);
    expect(redrawn()).toEqual([]);

    setHidden(false);
    expect(redrawn().length).toBeGreaterThan(0);
  });

  it('asks for no more frames and keeps its size once stopped', () => {
    start();
    stop?.();
    size = { width: 390, height: 700 };
    frame();

    expect(frames.size).toBe(0);
    expect(canvas.width).toBe(2560);
  });
});

describe('the water scene out of view', () => {
  it.each([
    ['above', -900],
    ['below', 900],
  ])('neither repaints nor resizes its canvas while %s the viewport', (_side, top) => {
    start();
    const view = vi.mocked(canvas.getBoundingClientRect);
    view.mockImplementation(() => rect({ left: 0, top, width: 390, height: 700 }));

    expect(redrawn()).toEqual([]);
    expect(canvas.width).toBe(2560);

    view.mockImplementation(() => rect({ left: 0, top: 0, ...size }));
    expect(redrawn().length).toBeGreaterThan(0);
  });
});

describe('the water scene after the visitor leaves', () => {
  setFlagsFromString('--expose-gc');
  const collect: () => void = runInNewContext('gc');

  function visit(): WeakRef<HTMLCanvasElement> {
    const page = main.cloneNode(true) as HTMLElement;
    document.body.append(page);
    const own = page.getElementsByTagName('canvas')[0] as HTMLCanvasElement;
    for (const span of page.getElementsByTagName('span')) {
      span.getClientRects = () => [rect(NUMBER)] as unknown as DOMRectList;
    }
    const leave = startWater(own, false);
    frame();
    expect(own.parentElement).toHaveAttribute('data-drawing');
    leave();
    page.remove();
    return new WeakRef(own);
  }

  it('keeps no hold on the canvas or its page', async () => {
    const seen = visit();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockClear();

    await new Promise(setImmediate);
    collect();

    expect(seen.deref()).toBeUndefined();
  });
});

describe('the broken water scene', () => {
  const pictures = (broken: boolean) => {
    start(broken);
    const seen: string[] = [];
    for (let i = 0; i < 80; i++) {
      seen.push(JSON.stringify(inSky(redrawn())));
    }
    return seen.filter((picture, i) => picture !== '[]' && picture === seen[i - 1]).length;
  };

  it('never lets the rain stand still when the page is missing', () => {
    expect(pictures(false)).toBe(0);
  });

  it('stalls the rain for part of each cycle when the page is broken', () => {
    expect(pictures(true)).toBeGreaterThan(20);
  });

  const lowest = (all: Glyph[]) =>
    all.filter((g) => g.alpha > 0.5).reduce((deepest, g) => Math.max(deepest, g.y), 0);

  it('sinks the last digit of a broken number under the waterline', () => {
    start(true);
    frame(200);
    const last = redrawn().filter((g) => g.x > NUMBER.left + NUMBER.width * 0.66);

    expect(lowest(last)).toBeGreaterThan(NUMBER.top + NUMBER.height + 2);
  });

  it('keeps a whole number standing on the waterline', () => {
    start(false);
    frame(200);

    expect(lowest(redrawn())).toBeLessThanOrEqual(NUMBER.top + NUMBER.height);
  });

  it('does nothing outside a main element', () => {
    document.body.append(wrapper);
    start();

    expect(frames.size).toBe(0);
    expect(wrapper).not.toHaveAttribute('data-drawing');
    wrapper.remove();
  });
});
