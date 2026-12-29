import { MS_PER_SECOND } from '@/lib/time/time';
import type { Flown } from '../city';
import type { Building } from '../layout';
import { type Pointer, visit } from '../pick';

const RADIANS_PER_PIXEL = 0.0045;
const CLICK_SLOP = 6;
const HOLD_MS = 320;
const DOUBLE_MS = 340;
const DOUBLE_REACH = 28;
const CITY_ROOT = '.city-canvas';
const WHEEL_APPROACH = 0.0022;
const PINCH_WHEEL_GAIN = 4;
const SMALL_WHEEL_STEP = 30;
const LINE_PIXELS = 16;
const FLING_LEAST_MS = 8;
const FLING_STALE_MS = 90;
const FASTEST_FLING = 4;
const PRIMARY_BUTTON = 0;
const MIDDLE_BUTTON = 1;
const SECONDARY_BUTTON = 2;
export const AWAY = { x: -1, y: -1 } as const;

export type Hands = {
  scene: Flown;
  input: Pointer;
  turn: (across: number, down: number) => void;
  slide: (right: number, forward: number) => void;
  approach: (amount: number) => void;
  perPixel: () => number;
  fling: (across: number, down: number) => void;
  interrupt: () => void;
  select: (building: Building | null) => void;
  dive: (spot: { x: number; y: number }, building: Building | null) => void;
};

type Spot = { x: number; y: number };
type Pinch = { apart: number; middle: Spot };
type Grip = 'turn' | 'slide';

const clamp = (value: number) => Math.max(-FASTEST_FLING, Math.min(FASTEST_FLING, value));

const pinchOf = ([a, b]: Spot[]): Pinch | null =>
  a && b
    ? {
        apart: Math.hypot(a.x - b.x, a.y - b.y),
        middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      }
    : null;

type Held = Map<number, Spot>;
type Drag = ReturnType<typeof dragger>;
type Pincher = ReturnType<typeof pincher>;

function spotOf({ canvas, view }: Flown, event: PointerEvent): Spot {
  const box = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - box.left) * view.width) / box.width,
    y: ((event.clientY - box.top) * view.height) / box.height,
  };
}

const point = (input: Pointer, { x, y }: Spot) => {
  input.x = x;
  input.y = y;
};

const holdOn = (host: HTMLElement, on: boolean) => host.toggleAttribute('data-held', on);

function pincher(hands: Hands, held: Held) {
  let pinch: Pinch | null = null;
  const look = () => pinchOf([...held.values()]);
  const start = () => {
    pinch = look();
  };
  const move = () => {
    const next = look();
    if (next && pinch) {
      if (next.apart > 0 && pinch.apart > 0) hands.approach(Math.log(next.apart / pinch.apart));
      const unit = hands.perPixel();
      const { x, y } = pinch.middle;
      hands.slide((x - next.middle.x) * unit, (next.middle.y - y) * unit);
    }
    pinch = next;
  };
  const drop = () => {
    pinch = null;
  };
  return [start, move, drop] as const;
}

function dragger(hands: Hands, held: Held, host: HTMLElement, [, , unpinch]: Pincher) {
  const { input } = hands;
  let timer = 0;
  let began = 0;
  let origin: Spot = AWAY;
  let grip: Grip = 'turn';
  let speed = { across: 0, down: 0, at: 0 };
  const calm = () => {
    window.clearTimeout(timer);
    unpinch();
  };
  const hold = () => {
    if (input.moved < CLICK_SLOP && held.size === 1) holdOn(host, true);
  };
  const start = (event: PointerEvent, spot: Spot) => {
    const { button, shiftKey, timeStamp } = event;
    const sliding = button === SECONDARY_BUTTON || button === MIDDLE_BUTTON || shiftKey;
    grip = sliding ? 'slide' : 'turn';
    began = timeStamp;
    origin = spot;
    speed = { across: 0, down: 0, at: timeStamp };
    if (event.pointerType === 'touch') timer = window.setTimeout(hold, HOLD_MS);
    else event.preventDefault();
  };
  const drag = ({ pointerType, timeStamp }: PointerEvent, from: Spot, to: Spot) => {
    const across = to.x - from.x;
    const down = to.y - from.y;
    input.moved += Math.hypot(across, down);
    if (input.moved < CLICK_SLOP) return;
    calm();
    if (timeStamp - began < HOLD_MS) holdOn(host, false);
    if (grip === 'slide') {
      const unit = hands.perPixel();
      hands.slide(-across * unit, down * unit);
      return;
    }
    const upright = pointerType !== 'touch' || host.hasAttribute('data-held');
    if (!upright && Math.abs(to.x - origin.x) <= Math.abs(to.y - origin.y)) return;
    const turned = across * RADIANS_PER_PIXEL;
    const tilted = upright ? -down * RADIANS_PER_PIXEL : 0;
    hands.turn(turned, tilted);
    const gap = Math.max(FLING_LEAST_MS, timeStamp - speed.at) / MS_PER_SECOND;
    speed = { across: clamp(turned / gap), down: clamp(tilted / gap), at: timeStamp };
  };
  const end = (at: number) => {
    const { across, down } = speed;
    if (grip === 'turn' && (across || down) && at - speed.at < FLING_STALE_MS) {
      hands.fling(across, down);
    }
  };
  return [start, drag, calm, end] as const;
}

function presser(hands: Hands, held: Held, [start, , calm]: Drag, [pinch]: Pincher) {
  const { input, scene } = hands;
  return (event: PointerEvent) => {
    if (event.button > SECONDARY_BUTTON) return;
    const spot = spotOf(scene, event);
    scene.canvas.parentElement?.focus({ preventScroll: true });
    hands.interrupt();
    held.set(event.pointerId, spot);
    scene.canvas.setPointerCapture?.(event.pointerId);
    calm();
    if (held.size > 1) {
      pinch();
      input.moved = CLICK_SLOP;
      return;
    }
    input.down = true;
    input.moved = 0;
    point(input, spot);
    start(event, spot);
    scene.repaint();
  };
}

function tapper(hands: Hands) {
  const { input, scene } = hands;
  let last: (Spot & { at: number }) | null = null;
  return (event: PointerEvent) => {
    const spot = spotOf(scene, event);
    point(input, spot);
    const building = input.aim();
    if (event.pointerType === 'mouse') {
      last = null;
      if (event.button === PRIMARY_BUTTON && !event.shiftKey) {
        hands.select(building);
        visit(building);
      }
      return;
    }
    const again =
      last &&
      event.timeStamp - last.at < DOUBLE_MS &&
      Math.hypot(spot.x - last.x, spot.y - last.y) < DOUBLE_REACH;
    last = again ? null : { at: event.timeStamp, ...spot };
    if (again) hands.dive(spot, building);
    else hands.select(building);
  };
}

function lifter(hands: Hands, held: Held, [, , calm, end]: Drag, host: HTMLElement) {
  const { input, scene } = hands;
  const tap = tapper(hands);
  return (event: PointerEvent) => {
    if (!held.delete(event.pointerId)) return;
    calm();
    if (held.size) return;
    input.down = false;
    if (input.moved < CLICK_SLOP && !host.hasAttribute('data-held')) tap(event);
    else {
      end(event.timeStamp);
      if (event.pointerType === 'touch' && input.moved >= CLICK_SLOP) point(input, AWAY);
    }
    holdOn(host, false);
    scene.repaint();
  };
}

function zooming(hands: Hands, host: HTMLElement, held: Held): void {
  const { signal } = hands.scene;
  const wheel = (event: WheelEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === 1 ? LINE_PIXELS : 1);
    const gain = event.ctrlKey && Math.abs(pixels) < SMALL_WHEEL_STEP ? PINCH_WHEEL_GAIN : 1;
    hands.approach(-pixels * WHEEL_APPROACH * gain);
  };
  let scaled = 1;
  const squeeze = (event: Event) => {
    const { scale = 1 } = event as Event & { scale?: number };
    if (held.size) return;
    event.preventDefault();
    if (event.type === 'gesturechange' && scale > 0) hands.approach(Math.log(scale / scaled));
    scaled = scale || 1;
  };
  host.addEventListener('wheel', wheel, { signal, passive: false });
  host.addEventListener('gesturestart', squeeze, { signal });
  host.addEventListener('gesturechange', squeeze, { signal });
}

function mover(hands: Hands, held: Held, [, dragTo]: Drag, [, pinch]: Pincher) {
  const { input, scene } = hands;
  return (event: PointerEvent) => {
    const spot = spotOf(scene, event);
    const from = held.get(event.pointerId);
    if (from) {
      held.set(event.pointerId, spot);
      if (held.size > 1) pinch();
      else dragTo(event, from, spot);
    }
    if (event.pointerType !== 'touch' || from) point(input, spot);
    scene.repaint();
  };
}

export function gestures(hands: Hands): void {
  const { scene, input } = hands;
  const { canvas, repaint, signal } = scene;
  const host = canvas.parentElement ?? canvas;
  const held: Held = new Map();
  const pinch = pincher(hands, held);
  const drag = dragger(hands, held, host, pinch);
  const [, , calm] = drag;

  const release = () => {
    calm();
    held.clear();
    input.down = false;
    holdOn(host, false);
  };

  const on = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    passive = true,
  ) => host.addEventListener(type, listener, { signal, passive });

  on('pointerdown', presser(hands, held, drag, pinch), false);
  on('pointermove', mover(hands, held, drag, pinch));
  on('pointerup', lifter(hands, held, drag, host));
  on('pointercancel', () => {
    release();
    point(input, AWAY);
    repaint();
  });
  on('pointerleave', (event) => {
    if (event.pointerType === 'touch' || held.size) return;
    point(input, AWAY);
    repaint();
  });
  on(
    'touchmove',
    (event) => {
      if (host.hasAttribute('data-held') || event.touches.length > 1) event.preventDefault();
    },
    false,
  );
  on('contextmenu', (event) => event.preventDefault(), false);
  zooming(hands, canvas.parentElement?.closest<HTMLElement>(CITY_ROOT) ?? host, held);
  signal.addEventListener('abort', release);
}
