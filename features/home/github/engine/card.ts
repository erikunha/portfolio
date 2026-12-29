import { type Camera, type Lens, project } from './camera';
import { cardDay } from './card-day';
import { type Building, FLOOR_HEIGHT } from './layout';
import { pullUrl } from './pick';

const BOX = {
  wide: 300,
  narrow: 280,
  margin: 8,
  beside: 22,
  inset: 10,
  above: 26,
  bottom: 20,
  edge: 16,
  clear: 4,
};
const DODGE = { step: 24, weight: 100_000, covers: 10_000_000 };
const ANCHOR_OVER_ROOF = 16;
const LINE_LENGTH = 100;
const LINE_CHECK_STEP = 6;
const TENTH = 10;
const HUNDREDTH = 100;

export type CardWords = {
  open: string;
  soFar: string;
  file: string;
  files: string;
  line: string;
  lines: string;
};

export type CardParts = {
  layer: HTMLElement;
  line: HTMLElement;
  box: HTMLElement;
  head: HTMLElement;
  title: HTMLElement;
  foot: HTMLElement;
  said: HTMLElement;
  range: HTMLElement;
};

export type CardSetup = {
  parts: CardParts;
  words: CardWords;
  locale: string;
  until: string;
  lens: Lens;
  width: number;
  height: number;
  narrow: boolean;
  from?: { left: number; top: number } | undefined;
  clash?: Clash | undefined;
};

type Edges = { left: number; top: number; right: number; bottom: number };

export type Clash = (card: Edges) => number;

export const footOf = ({ pull }: Building, words: CardWords, locale: string): string => {
  if (pull.open) return `${pull.commits}${words.soFar}`;
  const counted = (value: number, one: string, many: string) =>
    `${value.toLocaleString(locale)}${value === 1 ? one : many}`;
  const files = counted(pull.files, words.file, words.files);
  return `${files} · ${counted(pull.size, words.line, words.lines)}`;
};

export type CardShow = (
  building: Building | null,
  alpha: number,
  cam: Camera | null,
  announce: boolean,
) => void;

type Spot = { x: number; y: number; left: number; top: number };

function write(setup: CardSetup, building: Building): number {
  const { parts, words, locale, until } = setup;
  const { box, head, title, foot } = parts;
  const { pull } = building;
  const when = pull.open
    ? `${words.open} ${cardDay(locale, until, until)}`
    : cardDay(locale, pull.day, until);
  box.setAttribute('href', pullUrl(building));
  head.textContent = `${pull.repo} #${pull.number}  ${when}`;
  title.textContent = pull.title;
  title.hidden = pull.title === null;
  foot.textContent = footOf(building, words, locale);
  return box.offsetHeight;
}

const tenth = (value: number) => Math.round(value * TENTH) / TENTH;

const within = (least: number, most: number, value: number) =>
  Math.round(Math.max(least, Math.min(most, value)));

export function anchorOf(view: Lens, cam: Camera, building: Building): { x: number; y: number } {
  const spot = { x: 0, y: 0 };
  const roof = building.floors * FLOOR_HEIGHT + ANCHOR_OVER_ROOF;
  project(view, cam, [building.x, roof, building.z], spot);
  return spot;
}

function locate(spot: Spot, setup: CardSetup, building: Building, cam: Camera): void {
  const { x, y } = anchorOf(setup.lens, cam, building);
  spot.x = tenth(x);
  spot.y = tenth(y);
}

function reach(setup: CardSetup) {
  const { layer, range } = setup.parts;
  const picture = layer.getBoundingClientRect();
  const page = document.documentElement;
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(page);
  const shown = page.clientWidth || window.innerWidth;
  const held = document.activeElement === range;
  const ceiling = held ? range.offsetTop + range.offsetHeight + BOX.margin : BOX.margin;
  const header = (Number.parseFloat(scrollPaddingTop) || 0) + BOX.clear;
  const covered = Math.ceil(header - picture.top);
  const dock = (Number.parseFloat(scrollPaddingBottom) || 0) + BOX.edge;
  return {
    left: Math.max(BOX.margin, Math.ceil(BOX.edge - picture.left), setup.from?.left ?? 0),
    right: Math.min(setup.width - BOX.margin, Math.floor(shown - BOX.edge - picture.left)),
    header: covered,
    top: Math.max(ceiling, covered, setup.from?.top ?? 0),
    bottom: Math.min(
      setup.height - BOX.bottom,
      Math.floor(window.innerHeight - dock - picture.top),
    ),
    ceiling,
  };
}

function dodge(spot: Spot, clash: Clash, size: { width: number; height: number }, span: Edges) {
  const { width, height } = size;
  const across = (left: number) => within(span.left, span.right, left);
  const beside = [spot.x + BOX.beside, spot.x - BOX.beside - width, spot.x - width / 2];
  const lefts = [spot.left, ...[...beside, span.left, span.right].map(across)];
  const rows = Math.ceil(Math.max(0, span.bottom - span.top) / DODGE.step);
  const tops = [
    spot.top,
    ...Array.from({ length: rows + 1 }, (_, row) =>
      within(span.top, span.bottom, span.top + row * DODGE.step),
    ),
  ];
  const wanted = { left: spot.left, top: spot.top };
  let least = Number.POSITIVE_INFINITY;
  for (const left of lefts) {
    for (const top of tops) {
      const edges = { left, top, right: left + width, bottom: top + height };
      const covers =
        spot.x >= left && spot.x <= edges.right && spot.y >= top && spot.y <= edges.bottom;
      const moved = Math.abs(left - wanted.left) + Math.abs(top - wanted.top);
      const cost = clash(edges) * DODGE.weight + moved + (covers ? DODGE.covers : 0);
      if (cost >= least) continue;
      least = cost;
      spot.left = left;
      spot.top = top;
    }
  }
}

function clampSpot(spot: Spot, setup: CardSetup, boxWidth: number, boxHeight: number): boolean {
  const room = reach(setup);
  const widest = room.right - boxWidth;
  const floor = setup.height - boxHeight - BOX.bottom;
  const lowest = Math.max(Math.min(floor, room.bottom - boxHeight), room.ceiling);
  const highest = Math.max(room.header, Math.min(room.top, lowest));
  const over = spot.y - boxHeight - BOX.above;
  const right = spot.x + BOX.beside;
  const left = spot.x - BOX.beside - boxWidth;
  const flip = over < highest && right > widest;
  const under = flip && left < room.left && spot.y - boxHeight - BOX.margin < highest;
  spot.left = within(room.left, widest, flip ? left : right);
  spot.top = within(highest, lowest, under ? lowest : over);
  if (setup.clash) {
    const slack = lowest === floor ? BOX.bottom - BOX.margin : 0;
    const span = { left: room.left, top: highest, right: widest, bottom: lowest + slack };
    dodge(spot, setup.clash, { width: boxWidth, height: boxHeight }, span);
  }
  return room.header <= floor;
}

function crosses(clash: Clash, from: { x: number; y: number }, dx: number, dy: number): boolean {
  const steps = Math.ceil(Math.hypot(dx, dy) / LINE_CHECK_STEP);
  return Array.from({ length: steps + 1 }, (_, step) => {
    const share = step / Math.max(1, steps);
    const x = from.x + dx * share;
    const y = from.y + dy * share;
    return clash({ left: x, top: y, right: x + 1, bottom: y + 1 });
  }).some((covered) => covered > 0);
}

function mover(setup: CardSetup) {
  const { line, box } = setup.parts;
  const boxWidth = setup.narrow ? BOX.narrow : BOX.wide;
  const now: Spot = { x: 0, y: 0, left: 0, top: 0 };
  const drawn: Spot = { x: 0, y: 0, left: 0, top: 0 };
  let fresh = true;
  box.style.width = `${boxWidth}px`;
  const lead = (boxHeight: number) => {
    const start = within(now.left + BOX.inset, now.left + boxWidth - BOX.inset, now.x);
    const dx = start - now.x;
    const dy = (now.top > now.y ? now.top : now.top + boxHeight) - now.y;
    const turn = `rotate(${Math.atan2(dy, dx)}rad) scaleX(${Math.hypot(dx, dy) / LINE_LENGTH})`;
    const hidden = setup.clash && crosses(setup.clash, now, dx, dy);
    line.style.visibility = hidden ? 'hidden' : '';
    line.style.transform = `translate(${now.x}px,${now.y}px) ${turn}`;
  };
  return {
    reset: () => {
      fresh = true;
    },
    move: (building: Building, cam: Camera, boxHeight: number) => {
      locate(now, setup, building, cam);
      const inView = clampSpot(now, setup, boxWidth, boxHeight);
      const shifted = fresh || now.left !== drawn.left || now.top !== drawn.top;
      if (shifted) box.style.transform = `translate(${now.left}px,${now.top}px)`;
      if (shifted || now.x !== drawn.x || now.y !== drawn.y) {
        lead(boxHeight);
        Object.assign(drawn, now);
      }
      fresh = false;
      return inView;
    },
  };
}

export function card(setup: CardSetup): CardShow {
  const { layer, line, box, head, title, foot, said } = setup.parts;
  const spot = mover(setup);
  let shown: Building | null = null;
  let spoken: Building | null = null;
  let boxHeight = 0;
  let fade = Number.NaN;

  const announceOnce = (building: Building, announce: boolean) => {
    if (announce && spoken !== building) {
      const name = document.createElement('span');
      name.lang = 'en';
      name.textContent = title.textContent;
      const named = title.textContent ? [name, '. '] : [];
      said.replaceChildren(`${head.textContent}. `, ...named, foot.textContent ?? '');
    }
    spoken = announce ? building : null;
  };
  const dim = (alpha: number) => {
    const opacity = Math.round(alpha * HUNDREDTH) / HUNDREDTH;
    if (opacity === fade) return;
    fade = opacity;
    box.style.visibility = fade ? '' : 'hidden';
    box.style.opacity = String(fade);
    line.style.opacity = String(fade);
  };

  return (building, alpha, cam, announce) => {
    if (layer.hidden === Boolean(building)) layer.hidden = !building;
    if (!(building && cam)) return;
    if (building !== shown) {
      shown = building;
      boxHeight = write(setup, building);
      spot.reset();
    }
    announceOnce(building, announce);
    dim(spot.move(building, cam, boxHeight) ? alpha : 0);
  };
}
