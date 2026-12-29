import { githubCityCanvas } from '@/content/github-city-canvas';
import type { SiteLocale } from '@/content/site-locale';
import { type Camera, project } from '@/features/home/github/engine/camera';
import type { Flown } from '@/features/home/github/engine/city';
import { type Building, FLOOR_HEIGHT } from '@/features/home/github/engine/layout';
import type { Light } from '@/features/home/github/engine/nav/navigator';
import { spreadOf } from '@/features/home/github/engine/nav/places';
import { type Box, covers } from './boxes';
import { button, el } from './dom';

const MONTH_LIFT = 22;
const MONTH_KEY_LENGTH = 'YYYY-MM'.length;
const MOST_WALLS = 60;
const GAP = 4;
const MARGIN = 8;
const NEAR_REACH = 150;
const HALF = 0.5;
const CELL = 8;

type Step = readonly [across: number, down: number];

const HERE: Step = [0, 0];
const SLIGHT = 0.6;
const ASIDE = 0.8;
const FAR = 1.2;
const TWO = 2;
const STEPS: readonly Step[] = [
  HERE,
  [0, -1],
  [0, 1],
  [-SLIGHT, 0],
  [SLIGHT, 0],
  [-ASIDE, -1],
  [ASIDE, -1],
  [-ASIDE, 1],
  [ASIDE, 1],
  [0, -TWO],
  [0, TWO],
  [-FAR, 0],
  [FAR, 0],
];

type Rank = 'first' | 'month' | 'quiet';
type Spot = readonly [number, number, number];

export type Tag = {
  element: HTMLButtonElement;
  level: 'repo' | 'month';
  rank: Rank;
  spots: Spot[];
  reseat: () => void;
  buildings: readonly Building[];
  light?: Light | undefined;
};

type Group = [string, Building[]];

const grouped = (buildings: readonly Building[], key: (one: Building) => string): Group[] => {
  const groups = new Map<string, Building[]>();
  for (const one of buildings) {
    const own = groups.get(key(one));
    if (own) own.push(one);
    else groups.set(key(one), [one]);
  }
  return [...groups].sort(([, a], [, b]) => b.length - a.length);
};

function spotsOf(own: readonly Building[]): Spot[] {
  const { x, z, top } = spreadOf(own);
  const roof = top * FLOOR_HEIGHT;
  return [roof + MONTH_LIFT, roof * HALF, MONTH_LIFT].map((height) => [x, height, z] as const);
}

function wallsOf(own: readonly Building[]): Spot[] {
  const every = Math.ceil(own.length / MOST_WALLS);
  return own
    .filter((_, at) => at % every === 0)
    .map(({ x, z, floors }) => [x, floors * FLOOR_HEIGHT * HALF, z] as const);
}

const nearestFirst = (spots: Spot[], { sinHeading, cosHeading }: Camera) =>
  spots.sort(
    ([x, , z], [otherX, , otherZ]) =>
      x * sinHeading + z * cosHeading - (otherX * sinHeading + otherZ * cosHeading),
  );

export type TagSetup = {
  locale: SiteLocale;
  press: (tag: Tag) => void;
};

type Named = Omit<Tag, 'element' | 'reseat'> & { name: string; count: number };

const LEVEL_CLASS = { repo: 'city-tag-repo', month: 'city-tag-month' } as const;
const RANK_CLASS = { first: 'city-tag-first', quiet: 'city-tag-quiet', month: '' } as const;
const OFF = 'data-off';

function made({ locale, press }: TagSetup, { name, count, ...rest }: Named): Tag {
  const words = githubCityCanvas[locale];
  const counted = count.toLocaleString(words.dates);
  const unit = count === 1 ? words.single : words.unit;
  const element = button(`${name}: ${counted} ${unit}`, () => press(tag), {
    class: `city-tag ${LEVEL_CLASS[rest.level]} ${RANK_CLASS[rest.rank]}`,
    'aria-pressed': 'false',
    [OFF]: true,
  });
  element.append(
    el('span', rest.level === 'repo' ? { translate: 'no', 'data-from-feed': true } : {}, name),
    el('b', {}, counted),
  );
  const tag: Tag = {
    ...rest,
    element,
    reseat: () => {
      tag.spots = [...rest.spots];
    },
  };
  tag.reseat();
  return tag;
}

const monthName = (month: string, locale: string) =>
  new Date(month).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' }).replace('.', '');

const shortName = (repo: string) => repo.slice(repo.lastIndexOf('/') + 1);

function nameOf(repo: string, repos: Group[]): string {
  const name = shortName(repo);
  return repos.some(([other]) => other !== repo && shortName(other) === name) ? repo : name;
}

function monthsOf(scene: Flown, setup: TagSetup, repos: Group[]): Tag[] {
  const { merged, done } = scene.city;
  const main = repos[0]?.[0];
  return grouped(done, (one) => one.pull.day.slice(0, MONTH_KEY_LENGTH)).map(([month, all]) => {
    const active = grouped(all, (one) => one.pull.repo);
    const [repo, own] = active.find(([name]) => name === main) ?? (active[0] as Group);
    const date = monthName(month, githubCityCanvas[setup.locale].dates);
    const from = merged.findIndex((pull) => pull.repo === repo && pull.day.startsWith(month));
    return made(setup, {
      level: 'month',
      rank: 'month',
      name: repos.length > 1 ? `${nameOf(repo, repos)} · ${date}` : date,
      count: own.length,
      buildings: own,
      spots: spotsOf(own),
      light: [from, from + own.length],
    });
  });
}

export function tagsOf(scene: Flown, setup: TagSetup): Tag[] {
  const groups = grouped(scene.city.done, (one) => one.pull.repo);
  const repos = groups.map(([repo, own]) =>
    made(setup, {
      level: 'repo',
      rank: own.length > 1 ? 'first' : 'quiet',
      name: nameOf(repo, groups),
      count: own.length,
      buildings: own,
      spots: wallsOf(own),
    }),
  );
  const months = monthsOf(scene, setup, groups);
  return [
    ...repos.filter((tag) => tag.rank === 'first').reverse(),
    ...(months.length > 1 ? months : []),
    ...repos.filter((tag) => tag.rank === 'quiet'),
  ];
}

export type Space = {
  taken: readonly Box[];
  card: readonly Box[];
  kept: readonly Box[];
  field: { top: number; bottom: number };
  most: number;
  months: number;
  roam: boolean;
  stay: boolean;
};

export type Seat = { tag: Tag; box: Box };
type Sight = { scene: Flown; cam: Camera };
type Try = readonly [at: Spot, step: Step];

function beside(tag: Tag, [at, step]: Try, { scene: { view }, cam }: Sight): Box | null {
  const spot = { x: 0, y: 0 };
  if (project(view.lens, cam, at, spot) <= NEAR_REACH) return null;
  const [across, down] = step;
  const nudged = step !== HERE;
  const seen = spot.x >= 0 && spot.x <= view.width && spot.y >= 0 && spot.y <= view.height;
  if (nudged && !seen) return null;
  const { offsetWidth: width, offsetHeight: height } = tag.element;
  const widest = view.width - MARGIN - width;
  const wanted = Math.round(spot.x - width / 2 + across * (width + GAP));
  const left = nudged ? Math.max(MARGIN, Math.min(widest, wanted)) : wanted;
  const top = Math.round(spot.y - height + down * (height + GAP));
  const inside =
    left >= MARGIN && left <= widest && top >= MARGIN && top + height <= view.height - MARGIN;
  return inside ? { left, top, right: left + width, bottom: top + height } : null;
}

const free = (box: Box, busy: readonly Box[]) => !busy.some((other) => covers(box, other, GAP));

function seat(tag: Tag, sight: Sight, busy: readonly Box[], remember: boolean): Box | null {
  for (const step of STEPS) {
    for (const [index, at] of tag.spots.entries()) {
      const box = beside(tag, [at, step], sight);
      if (!(box && free(box, busy))) continue;
      if (remember && index) tag.spots.unshift(...tag.spots.splice(index, 1));
      return box;
    }
  }
  return null;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function anchorOf(tag: Tag, { scene: { view }, cam }: Sight, { field, stay }: Space) {
  let outside: { x: number; y: number } | null = null;
  for (const at of tag.spots) {
    const spot = { x: 0, y: 0 };
    if (project(view.lens, cam, at, spot) <= NEAR_REACH) continue;
    if (spot.x >= 0 && spot.x <= view.width && spot.y >= field.top && spot.y <= field.bottom) {
      return spot;
    }
    outside ??= spot;
  }
  if (!(stay && outside)) return null;
  return { x: clamp(outside.x, 0, view.width), y: clamp(outside.y, field.top, field.bottom) };
}

type Hunt = { busy: readonly Box[]; packed: boolean };
type Row = { top: number; width: number; height: number; last: number; busy: readonly Box[] };

function freeColumn(row: Row, column: number, way: -1 | 1): Box | null {
  const { top, width, height, last, busy } = row;
  for (let at = column; at >= 0 && at <= last; ) {
    const left = MARGIN + at * CELL;
    const box = { left, top, right: left + width, bottom: top + height };
    const hit = busy.find((other) => covers(box, other, GAP));
    if (!hit) return box;
    const edge =
      way > 0
        ? Math.ceil((hit.right + GAP - MARGIN) / CELL) - 1
        : Math.floor((hit.left - GAP - width - MARGIN) / CELL) + 1;
    at = way > 0 ? Math.max(at + 1, edge) : Math.min(at - 1, edge);
  }
  return null;
}

function nearest(tag: Tag, sight: Sight, { busy, packed }: Hunt, space: Space): Box | null {
  const spot = anchorOf(tag, sight, space);
  if (!spot) return null;
  const { width: across } = sight.scene.view;
  const { offsetWidth: width, offsetHeight: height } = tag.element;
  const last = Math.floor((across - MARGIN - width - MARGIN) / CELL);
  if (last < 0) return null;
  const from = clamp(Math.floor((spot.x - width / 2 - MARGIN) / CELL), 0, last);
  let found: Box | null = null;
  let least = Number.POSITIVE_INFINITY;
  const offer = (box: Box | null) => {
    if (!box) return;
    const away = Math.hypot(box.left + width / 2 - spot.x, box.bottom - spot.y);
    if (away >= least) return;
    found = box;
    least = away;
  };
  for (let top = space.field.top; top + height <= space.field.bottom; top += CELL) {
    const row = { top, width, height, last, busy };
    if (packed) {
      const box = freeColumn(row, 0, 1);
      if (box) return box;
    } else if (Math.abs(top + height - spot.y) < least) {
      offer(freeColumn(row, from, -1));
      offer(freeColumn(row, from + 1, 1));
    }
  }
  return found;
}

function find(tag: Tag, sight: Sight, hunt: Hunt, space: Space): Box | null {
  const clear = [...hunt.busy, ...space.kept];
  const seated = hunt.packed ? null : seat(tag, sight, clear, !space.stay);
  const first = tag.rank === 'first';
  if (seated || !(first || (tag.rank === 'month' && space.roam))) return seated;
  const roamed = nearest(tag, sight, { ...hunt, busy: clear }, space);
  return roamed ?? (first ? nearest(tag, sight, hunt, space) : null);
}

function allowed(tag: Tag, dated: number, placed: number, { most, months }: Space): boolean {
  if (tag.rank === 'quiet') return true;
  return placed < most && !(tag.rank === 'month' && dated >= months);
}

function arrange(tags: readonly Tag[], sight: Sight, space: Space, packed: boolean) {
  const { taken, card } = space;
  const placed: Seat[] = [];
  const boxes = new Map<Tag, Box>();
  let dated = 0;
  for (const tag of tags) {
    if (!allowed(tag, dated, placed.length, space)) continue;
    const first = tag.rank === 'first';
    const busy = [...taken, ...placed.map((one) => one.box), ...(first ? [] : card)];
    const box = find(tag, sight, { busy, packed: packed && first }, space);
    if (!box) continue;
    boxes.set(tag, box);
    if (tag.rank === 'month') dated++;
    if (tag.rank !== 'quiet') placed.push({ tag, box });
  }
  return { placed, boxes };
}

function crowded(tags: readonly Tag[], boxes: Map<Tag, Box>, { kept }: Space): number {
  return tags.filter((tag) => {
    const box = boxes.get(tag);
    if (tag.rank !== 'first') return false;
    return !box || kept.some((other) => covers(box, other, GAP));
  }).length;
}

export function placeTags(tags: readonly Tag[], scene: Flown, cam: Camera, space: Space): Seat[] {
  const sight = { scene, cam };
  for (const tag of tags) if (tag.level === 'repo') nearestFirst(tag.spots, cam);
  let done = arrange(tags, sight, space, false);
  const missed = crowded(tags, done.boxes, space);
  if (missed) {
    const packed = arrange(tags, sight, space, true);
    if (crowded(tags, packed.boxes, space) < missed) done = packed;
  }
  for (const tag of tags) {
    const box = done.boxes.get(tag);
    tag.element.toggleAttribute(OFF, !box);
    if (box) tag.element.style.transform = `translate(${box.left}px,${box.top}px)`;
  }
  return done.placed;
}
