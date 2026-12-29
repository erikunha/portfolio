import type { CityPull } from '@/features/home/github/model/city-snapshot';
import { MS_PER_SECOND } from '@/lib/time/time';
import { type Lens, lens } from './camera';
import { type CardParts, type CardShow, type CardWords, type Clash, card } from './card';
import { framePainter, type Pilot } from './frame';
import { type Engine, engine, type View } from './gl';
import { bindRange, type RangeSetup } from './keyboard';
import { type Building, type City, finishedSeconds, layout } from './layout';
import { frameLoop, type Play } from './loop';
import { type Pointer, picker } from './pick';
import { shadesOf } from './shade';
import { tally } from './tally';

const CARD_REST_MS = 180;
const CARD_REST_FRAMES = 3;
const SETTLE_MS = 200;
const MAX_RATIO = 1.5;
const MAX_PIXELS = 1_800_000;
const SHARE_TO_BEGIN = 0.15;
const EARLIER_SIGHT_FIRST = 0.05;
const EARLIER_SIGHT_SECOND = 0.1;
const BEGINNING = { threshold: [0, EARLIER_SIGHT_FIRST, EARLIER_SIGHT_SECOND, SHARE_TO_BEGIN] };

const onScreen = ({ intersectionRatio, intersectionRect }: IntersectionObserverEntry) =>
  intersectionRatio >= SHARE_TO_BEGIN ||
  intersectionRect.height >= window.innerHeight * SHARE_TO_BEGIN;

export const NO_CITY = 'none';

export type CityState = { clock?: number; held?: number };

export type CityParts = CardParts & {
  root: HTMLElement;
  range: HTMLInputElement;
};

export type CityOptions = {
  pulls: readonly CityPull[];
  checks: number;
  until: string;
  locale: string;
  words: CardWords;
  narrow: () => boolean;
  motion: (apply: (on: boolean) => void) => () => void;
  state: CityState;
  drive: Drive;
  lens?: ((found: Lens, width: number, height: number) => Lens) | undefined;
  room?: ((width: number, height: number) => Room) | undefined;
  clash?: Clash | undefined;
};

export type Room = { left: number; top: number; right: number; bottom: number };

export type Flown = {
  canvas: HTMLCanvasElement;
  city: City;
  view: View;
  play: Play;
  repaint: () => void;
  signal: AbortSignal;
};

export type Drive = (scene: Flown) => { input: Pointer; pilot?: Pilot };

type Run = { end: () => void; repaint: () => void; settle: () => void };

type Ready = {
  canvas: HTMLCanvasElement;
  city: City;
  view: View;
  gpu: Engine;
  signal: AbortSignal;
};

const nothing = () => undefined;

function viewOf(canvas: HTMLCanvasElement, narrow: boolean, framing: CityOptions['lens']): View {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  return {
    width,
    height,
    narrow,
    ratio: Math.min(
      MAX_RATIO,
      window.devicePixelRatio || 1,
      Math.sqrt(MAX_PIXELS / (width * height)),
    ),
    lens: framing?.(lens(width, height, narrow), width, height) ?? lens(width, height, narrow),
    shade: shadesOf(canvas),
  };
}

function cardOn(parts: CityParts, options: CityOptions, view: View) {
  const scope = parts.root.closest('.github-city, [data-city-scope]');
  const copy = scope?.querySelector<HTMLElement>('[data-city-copy]');
  const room = options.room?.(view.width, view.height);
  const floor = room?.bottom ?? Math.min(view.height, copy?.offsetTop || view.height);
  const showCard = card({
    parts,
    words: options.words,
    locale: options.locale,
    until: options.until,
    ...view,
    height: floor,
    width: room?.right ?? view.width,
    from: room,
    clash: options.clash,
  });
  return { showCard, floor };
}

function watchSight(
  canvas: HTMLCanvasElement,
  play: Play,
  loop: ReturnType<typeof frameLoop>,
  signal: AbortSignal,
): () => void {
  const sight = new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    play.seen = entry?.isIntersecting ?? false;
    play.begun ||= entry !== undefined && onScreen(entry);
    loop.gate();
  }, BEGINNING);
  sight.observe(canvas);
  document.addEventListener('visibilitychange', loop.gate, { signal });
  window.addEventListener('scroll', loop.once, { passive: true, signal });
  return () => sight.disconnect();
}

const finishedAt = (city: City) => finishedSeconds(city.wip.length) * MS_PER_SECOND;

function playOf({ clock = 0, held = 0 }: CityState): Play {
  const previous = clock / MS_PER_SECOND;
  return { clock, held, previous, step: -1, on: false, seen: false, begun: clock > 0 };
}

function bindStep(
  range: HTMLInputElement,
  { words, locale, until }: CityOptions,
  step: Pick<RangeSetup, 'city' | 'play' | 'chosen' | 'changed' | 'signal'>,
): void {
  range.disabled = false;
  bindRange({ range, words, locale, until, ...step });
  for (const moved of ['focus', 'blur']) {
    range.addEventListener(moved, step.changed, { signal: step.signal });
  }
}

function readableCard(
  { root, layer, box }: CityParts,
  signal: AbortSignal,
  repaint: () => void,
  show: CardShow,
): CardShow {
  let frame = 0;
  let previous: PointerEvent | null = null;
  const cancel = () => {
    window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const release = () => {
    previous = null;
    cancel();
    repaint();
  };
  const crossing = (event: PointerEvent) => {
    const from = previous;
    previous = event;
    if (!from || layer.hidden || event.buttons || event.pointerType !== 'mouse') return;
    const { left, top, width, height } = box.getBoundingClientRect();
    const distance = (point: PointerEvent) =>
      Math.hypot(point.clientX - left - width / 2, point.clientY - top - height / 2);
    cancel();
    if (distance(event) >= distance(from)) return;
    const deadline = performance.now() + CARD_REST_MS;
    let remaining = CARD_REST_FRAMES;
    const rest = (now: number) => {
      remaining--;
      if (remaining > 0 || now < deadline) frame = window.requestAnimationFrame(rest);
      else {
        frame = 0;
        repaint();
      }
    };
    frame = window.requestAnimationFrame(rest);
  };
  root.addEventListener('pointermove', crossing, { signal });
  root.addEventListener('pointerdown', release, { signal });
  root.addEventListener('pointerleave', release, { signal });
  box.addEventListener('pointerleave', release, { signal });
  signal.addEventListener('abort', cancel);
  return (building, alpha, cam, announce) => {
    if (cam && !announce && !layer.hidden && (frame || box.matches(':hover'))) return;
    show(building, alpha, cam, announce);
  };
}

function run(parts: CityParts, options: CityOptions, ready: Ready): Run {
  const { canvas, city, view, gpu, signal } = ready;
  const { state, until, locale } = options;
  const play = playOf(state);
  let repaint: () => void = nothing;
  const flown = { canvas, city, view, play, repaint: () => repaint(), signal };
  const { input, pilot } = options.drive(flown);
  const scope = parts.root.closest('.github-city, [data-city-scope]');
  const { showCard, floor } = cardOn(parts, options, view);
  const standing = { merged: city.merged, checks: options.checks };
  const count = tally(scope, standing, locale, until);
  const pick = picker(city, view.lens);
  const stage = { lens: view.lens, width: view.width, floor };
  const paint = framePainter({
    canvas,
    city,
    stage,
    gpu,
    pick,
    showCard: readableCard(parts, signal, flown.repaint, showCard),
    input,
    play,
    count,
    pilot,
  });
  const loop = frameLoop(play, input, paint, { live: gpu.live, late: gpu.coarsen });
  const settle = () => {
    scope?.removeAttribute('data-moving');
    showCard(null, 0, null, false);
    count(city.merged.length);
  };
  repaint = loop.once;
  const chosen = (building: Building) => pilot?.seek?.(building, stage);
  bindStep(parts.range, options, { city, play, chosen, changed: loop.once, signal });
  const unwatch = watchSight(canvas, play, loop, signal);
  const unsubscribe = options.motion((on) => {
    play.on = on;
    if (!on) play.clock = Math.max(play.clock, finishedAt(city));
    loop.gate();
  });
  const end = () => {
    state.clock = play.clock;
    state.held = play.held;
    loop.rest();
    unwatch();
    unsubscribe();
    settle();
  };
  return { end, repaint: loop.gate, settle };
}

function renewed(old: HTMLCanvasElement): HTMLCanvasElement {
  const next = old.cloneNode() as HTMLCanvasElement;
  old.replaceWith(next);
  return next;
}

function scene(parts: CityParts, options: CityOptions, again: boolean): () => void {
  const { root } = parts;
  const old = root.querySelector('canvas');
  if (!old) return nothing;
  const canvas = again ? renewed(old) : old;
  const halt = new AbortController();
  const { signal } = halt;
  const pause = () =>
    new Promise<void>((go) => {
      window.setTimeout(() => {
        if (!signal.aborted) go();
      });
    });
  let release: () => void = nothing;
  let end: () => void = nothing;
  let settle: () => void = nothing;
  const stop = () => {
    halt.abort();
    end();
    release();
  };
  const away = (gone: boolean) => {
    if (gone) {
      root.dataset['city'] = NO_CITY;
      settle();
    } else delete root.dataset['city'];
  };
  const fail = () => {
    stop();
    away(true);
  };
  const start = async () => {
    await pause();
    const view = viewOf(canvas, options.narrow(), options.lens);
    const city = layout(options.pulls, view.narrow);
    await pause();
    let redraw: () => void = nothing;
    const gpu = engine({ canvas, city, view, pause, redraw: () => redraw(), away, fail });
    if (!gpu) {
      fail();
      return;
    }
    release = gpu.stop;
    await gpu.build();
    await pause();
    const running = run(parts, options, { canvas, city, view, gpu, signal });
    ({ end, settle } = running);
    redraw = running.repaint;
  };
  start().catch(fail);
  return stop;
}

export function mountCity(parts: CityParts, options: CityOptions): () => void {
  const { root } = parts;
  let stop: () => void = nothing;
  let size = '';
  let timer = 0;
  const sizeOf = (element: Element) => `${element.clientWidth}x${element.clientHeight}`;
  const show = (again: boolean) => {
    stop = scene(parts, options, again);
    const canvas = root.querySelector('canvas');
    if (!canvas) return;
    size = sizeOf(canvas);
    watch.observe(canvas);
  };
  const resized = (target: Element) => {
    if (!target.clientWidth || root.dataset['city'] === NO_CITY) return;
    if (size === sizeOf(target)) return;
    watch.disconnect();
    stop();
    show(true);
  };
  const watch = new ResizeObserver(([entry]) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => entry && resized(entry.target), SETTLE_MS);
  });
  show(false);
  return () => {
    watch.disconnect();
    window.clearTimeout(timer);
    stop();
  };
}
