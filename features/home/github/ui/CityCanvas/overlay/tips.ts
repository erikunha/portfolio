import type { CityCanvasCopy } from '@/content/github-city-canvas';
import { BUILD_SECONDS } from '@/features/home/github/engine/layout';
import type { Move, Navigator } from '@/features/home/github/engine/nav/navigator';
import { drawing, el, type Stroke } from './dom';

export const WAIT_SECONDS = 0.8;
export const STEP_SECONDS = 1.9;
const REACH = { turn: 0.24, tilt: -0.12, walk: 150, closer: 0.22 } as const;
const TURN = Math.PI * 2;

const SWIPE_PX = 6;
const PASSING_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta']);

export const GESTURES = ['turn', 'tilt', 'move', 'zoom'] as const;
type Gesture = (typeof GESTURES)[number];
type Hand = 'pointer' | 'touch';

const out = (progress: number) => (1 - Math.cos(progress * TURN)) / 2;

const MOVES: Record<Gesture, (progress: number) => Move> = {
  turn: (progress) => ({ turn: REACH.turn * out(progress) }),
  tilt: (progress) => ({ tilt: REACH.tilt * out(progress) }),
  move: (progress) => {
    const step = REACH.walk * out((progress * 2) % 1);
    return progress * 2 < 1 ? { forward: step } : { right: step };
  },
  zoom: (progress) => ({ zoom: 1 - REACH.closer * out(progress) }),
};

const MOUSE = 'M24 22a8 8 0 0 1 16 0v14a8 8 0 0 1-16 0zM32 14v12M24 26h16';
const LEFT_PRESS = 'M24 26v-4a8 8 0 0 1 8-8v12z';
const RIGHT_PRESS = 'M40 26v-4a8 8 0 0 0-8-8v12z';
const WHEEL = 'M30.500 17h3v6h-3z';
const FINGER = 'M28 48c-3-4-8-9-9-12s2-4 4-2l5 4V18a3 3 0 0 1 6 0v13l8 2c3 1 4 3 3 7l-2 8z';
const PAIR = 'M22 24a4 4 0 0 1 8 0v18a4 4 0 0 1-8 0zM34 24a4 4 0 0 1 8 0v18a4 4 0 0 1-8 0z';
const NEAR = 'M19 28a5 5 0 1 0 10 0a5 5 0 1 0-10 0z';
const FAR = 'M35 28a5 5 0 1 0 10 0a5 5 0 1 0-10 0z';
const SIDES = 'M14 28H4m4-4-4 4 4 4M50 28h10m-4-4 4 4-4 4';
const ENDS = 'M32 10V2m-3 3 3-3 3 3M32 46v8m-3-3 3 3 3-3';
const WHEEL_ENDS = 'M50 16v14m-3-11 3-3 3 3m-6 8 3 3 3-3';
const PINCH_ENDS = 'M14 28H6m4-4-4 4 4 4M50 28h8m-4-4 4 4-4 4';
const HOLD = 'M22 18a9 9 0 1 1 18 0';

const mouse = (ends: string, press: string): Stroke[] => [
  { d: ends },
  { d: MOUSE, name: 'hand' },
  { d: press, name: 'hand press' },
];

const PICTURES: Record<Hand, Record<Gesture, Stroke[]>> = {
  pointer: {
    turn: mouse(SIDES, LEFT_PRESS),
    tilt: mouse(ENDS, LEFT_PRESS),
    move: mouse(SIDES + ENDS, RIGHT_PRESS),
    zoom: [{ d: WHEEL_ENDS }, { d: MOUSE }, { d: WHEEL, name: 'wheel press' }],
  },
  touch: {
    turn: [{ d: SIDES }, { d: FINGER, name: 'hand' }],
    tilt: [{ d: ENDS }, { d: HOLD, name: 'hold' }, { d: FINGER, name: 'hand' }],
    move: [{ d: SIDES + ENDS }, { d: PAIR, name: 'hand' }],
    zoom: [{ d: NEAR, name: 'pinch near' }, { d: FAR, name: 'pinch far' }, { d: PINCH_ENDS }],
  },
};

export type Tips = {
  element: HTMLElement;
  frame: (seconds: number) => boolean;
  holds: () => boolean;
  listen: (section: Element, signal: AbortSignal) => void;
};

export type TipsSetup = {
  words: CityCanvasCopy['tips'];
  nav: () => Navigator;
  still: () => boolean;
  visit: { seen: boolean };
};

function tipOf(gesture: Gesture, hand: Hand, words: CityCanvasCopy['tips']): HTMLElement {
  return el(
    'div',
    { class: 'city-tip', 'data-gesture': gesture },
    drawing('0 0 64 56', PICTURES[hand][gesture]) as unknown as HTMLElement,
    el('span', {}, words[hand][gesture]),
  );
}

function watchTaking(section: HTMLElement, signal: AbortSignal, take: () => void): void {
  const options = { capture: true, passive: true, signal };
  let from = { x: 0, y: 0 };
  const pressed = ({ pointerType, clientX, clientY }: PointerEvent) => {
    from = { x: clientX, y: clientY };
    if (pointerType !== 'touch') take();
  };
  const moved = ({ pointerType, clientX, clientY }: PointerEvent) => {
    const across = Math.abs(clientX - from.x);
    if (pointerType === 'touch' && across > SWIPE_PX && across > Math.abs(clientY - from.y)) {
      take();
    }
  };
  const zoomed = ({ ctrlKey, metaKey }: WheelEvent) => {
    if (ctrlKey || metaKey) take();
  };
  const keyed = ({ key, target }: KeyboardEvent) => {
    if (key === 'Escape' || (!PASSING_KEYS.has(key) && section.contains(target as Node))) take();
  };
  section.addEventListener('pointerdown', pressed, options);
  section.addEventListener('pointermove', moved, options);
  section.addEventListener('pointerup', take, options);
  section.addEventListener('wheel', zoomed, options);
  document.addEventListener('keydown', keyed, options);
}

export function tips({ words, nav, still, visit }: TipsSetup): Tips {
  const hand: Hand = window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'pointer';
  const element = el('div', { class: 'city-tips', 'aria-hidden': 'true', hidden: true });
  let done = visit.seen;
  let drawn = '';

  const draw = (key: string, shown: readonly Gesture[]) => {
    if (drawn === key) return;
    drawn = key;
    element.hidden = false;
    element.toggleAttribute('data-still', shown.length > 1);
    element.replaceChildren(...shown.map((gesture) => tipOf(gesture, hand, words)));
    visit.seen = true;
  };

  const finish = (taken: boolean) => {
    if (done) return;
    done = true;
    visit.seen = true;
    element.hidden = true;
    if (taken && drawn) nav().keep();
    nav().show(null);
  };

  const interrupted = () => finish(true);

  return {
    element,
    frame: (seconds) => {
      if (done) return false;
      if (still()) {
        nav().keep();
        draw('still', GESTURES);
        return true;
      }
      const at = (seconds - BUILD_SECONDS - WAIT_SECONDS) / STEP_SECONDS;
      if (at < 0) return false;
      const gesture = GESTURES[Math.floor(at)];
      if (!gesture) {
        finish(false);
        return false;
      }
      draw(gesture, [gesture]);
      nav().show(MOVES[gesture](at % 1));
      return true;
    },
    holds: () => !done,
    listen: (section, signal) => watchTaking(section as HTMLElement, signal, interrupted),
  };
}
