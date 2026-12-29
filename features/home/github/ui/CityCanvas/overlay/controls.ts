import type { CityCanvasCopy } from '@/content/github-city-canvas';
import type { Navigator } from '@/features/home/github/engine/nav/navigator';
import { button, drawing, el } from './dom';

export const STEP = { turn: 0.3, tilt: 0.14, walk: 140, approach: 0.28 } as const;

const ICONS = {
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  home: 'M4 6h6a3 3 0 0 1 0 6H7M4 6l3-3M4 6l3 3',
  pad: 'M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6 2 8l2 2M12 6l2 2-2 2',
  open: 'M5 11l6-6M6 5h5v5',
  left: 'M13 8H3M7 4 3 8l4 4',
  right: 'M3 8h10M9 4l4 4-4 4',
  up: 'M8 13V3M4 7l4-4 4 4',
  down: 'M8 3v10M4 9l4 4 4-4',
  turnLeft: 'M13 12V9a4 4 0 0 0-4-4H3M6 2 3 5l3 3',
  turnRight: 'M3 12V9a4 4 0 0 1 4-4h6M10 2l3 3-3 3',
  tiltUp: 'M2 13h12M8 10V3M5 6l3-3 3 3',
  tiltDown: 'M2 3h12M8 6v7M5 10l3 3 3-3',
} as const;

type Icon = keyof typeof ICONS;
type Extra = Parameters<typeof button>[2];

function key(icon: Icon, name: string, press: () => void, extra: Extra = {}): HTMLButtonElement {
  const made = button(name, press, extra);
  made.append(drawing('0 0 16 16', [{ d: ICONS[icon] }]));
  return made;
}

const cross = (buttons: HTMLButtonElement[]) =>
  el(
    'div',
    { class: 'city-cross' },
    ...buttons.map((one, at) => {
      one.dataset['at'] = ['n', 'w', 'e', 's'][at] ?? '';
      return one;
    }),
  );

function padOf(words: CityCanvasCopy, nav: () => Navigator): HTMLElement {
  const turn = (across: number, down: number) => () => nav().turn(across, down);
  const walk = (right: number, ahead: number) => () => nav().slide(right, ahead);
  return el(
    'div',
    { class: 'city-pad', id: 'city-pad', hidden: true },
    cross([
      key('tiltUp', words.tiltUp, turn(0, -STEP.tilt)),
      key('turnLeft', words.turnLeft, turn(-STEP.turn, 0)),
      key('turnRight', words.turnRight, turn(STEP.turn, 0)),
      key('tiltDown', words.tiltDown, turn(0, STEP.tilt)),
    ]),
    cross([
      key('up', words.ahead, walk(0, STEP.walk)),
      key('left', words.left, walk(-STEP.walk, 0)),
      key('right', words.right, walk(STEP.walk, 0)),
      key('down', words.back, walk(0, -STEP.walk)),
    ]),
  );
}

export type Cluster = {
  element: HTMLElement;
  away: (away: boolean) => void;
  offer: (act: (() => void) | null) => void;
};

export function cluster(words: CityCanvasCopy, nav: () => Navigator): Cluster {
  const pad = padOf(words, nav);
  const expand = (expanded: boolean) => {
    pad.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    nav().repaint();
  };
  const toggle = key('pad', words.pad, () => expand(Boolean(pad.hidden)), {
    'aria-expanded': 'false',
    'aria-controls': 'city-pad',
  });
  const back = key('home', words.home, () => nav().home(), { class: 'city-back' });
  let visit: () => void = () => undefined;
  const open = key('open', words.openPull, () => visit(), { class: 'city-open', hidden: true });
  const element = el(
    'div',
    { class: 'city-nav', role: 'group', 'aria-label': words.controls },
    key('plus', words.closer, () => nav().approach(STEP.approach)),
    key('minus', words.farther, () => nav().approach(-STEP.approach)),
    toggle,
    pad,
    open,
    back,
  );
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || pad.hidden) return;
    expand(false);
    toggle.focus();
  });
  return {
    element,
    away: (away) => {
      back.toggleAttribute('data-away', away);
    },
    offer: (act) => {
      visit = act ?? visit;
      open.hidden = !act;
    },
  };
}

type Act = readonly [plain: () => void, shifted?: () => void];

export function keys(target: HTMLElement, nav: () => Navigator, signal: AbortSignal): void {
  const turn = (across: number, down: number) => () => nav().turn(across, down);
  const walk = (right: number, ahead: number) => () => nav().slide(right, ahead);
  const approach = (amount: number) => () => nav().approach(amount);
  const acts: Record<string, Act> = {
    ArrowLeft: [turn(-STEP.turn, 0), walk(-STEP.walk, 0)],
    ArrowRight: [turn(STEP.turn, 0), walk(STEP.walk, 0)],
    ArrowUp: [turn(0, -STEP.tilt), walk(0, STEP.walk)],
    ArrowDown: [turn(0, STEP.tilt), walk(0, -STEP.walk)],
    '+': [approach(STEP.approach)],
    '=': [approach(STEP.approach)],
    '-': [approach(-STEP.approach)],
    Home: [() => nav().home()],
  };
  const press = (event: KeyboardEvent) => {
    if (event.target !== target || event.ctrlKey || event.metaKey || event.altKey) return;
    const act = acts[event.key];
    if (!act) return;
    event.preventDefault();
    ((event.shiftKey && act[1]) || act[0])();
  };
  target.addEventListener('keydown', press, { signal });
}
