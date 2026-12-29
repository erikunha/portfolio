import type { CityPull } from '@/features/home/github/model/city-snapshot';

export const BUILD_SECONDS = 1.8;
export const FLOOR_HEIGHT = 8.6;
export const OPEN_DELAY_SECONDS = 0.4;
export const PLAZA_SHIFT = { wide: 56, narrow: -21 } as const;

const SMOOTH_RISE = 3;
const SMOOTH_FALL = 2;
const OPEN_STAGGER_SECONDS = 0.6;
const OPEN_RISE_SECONDS = 1.4;
const FINISHED_AFTER_BUILD_SECONDS = 2;
const WAVE_SPAN = 1.6;
const WAVE_STAGGER = 0.6;
export const RISE_PER_SECOND = WAVE_SPAN / BUILD_SECONDS;

const RANDOM_SEED = 11;
const RANDOM_FACTOR = 16807;
const RANDOM_MODULUS = 2147483647;
const MONTH_LENGTH = 'YYYY-MM'.length;
const OPENING_HEADING = 0.35;
const OPENING_TURN_PER_SECOND = 0.05;
const OPENING_RESTING = -0.19;
const GRID_SPACING = 37;
const GRID_EVERY = 6;
const GRID_STREET = 10;
const GRID_MARGIN = 22;
const VILLAGE_MARGIN = 2;
const ROUND_PLAZA = 120;
const ROUND_AVENUE = 96;
const ROUND_MOAT = 1.45;
const ROUND_MONTH_STREET = 18;
const ROUND_LEAST_WEDGE = 0.08;
const ROUND_WEDGE = 24;
const ROUND_OFF_AXIS = 0.1;
const ROUND_TALL = 18;
const ROUND = {
  wide: {
    back: 1.42,
    span: 4.77,
    spots: [
      { angle: -2.15, reach: 11 },
      { angle: -2.75, reach: 2 },
      { angle: -1.4, reach: 127 },
      { angle: -0.12, reach: 0 },
    ],
  },
  narrow: {
    back: 1.12,
    span: 5.93,
    spots: [
      { angle: -2.41, reach: 0 },
      { angle: -0.3, reach: 58 },
      { angle: -1.31, reach: 44 },
      { angle: -1.83, reach: 24 },
    ],
  },
} as const;
const TURN = Math.PI * 2;
const QUARTER = Math.PI / 2;
const SCALE_LEAST = 0.8;
const SCALE_MOST = 1.4;
const SCALE_ALLEY = 4;
const SCALE = { wide: 433_000, narrow: 250_300 } as const;
const FEW = 3;
const LINES_PER_FILE = 20;
const FLOORS_LEAST = 3;
const FLOORS_MOST = 42;
const FLOORS_SHORTEST_AT_DOUBLINGS = 4;
const FLOORS_TALLEST_AT_DOUBLINGS = 17.5;
const FLOORS_CURVE = 1.8;
const WIDTH_LEAST = 14;
const WIDTH_MOST = 31;
const WIDTH_BASE = 12;
const WIDTH_PER_DIFF_DOUBLING = 1.25;
const WIDTH_THREE_COLUMNS_OVER = 24;
const FACES_WITH_WINDOWS = 2;
const MOST_COLUMNS = 3;
const FEWEST_COLUMNS = 2;
const LIT_EXTRA = 1;
const LIT_SHARE = 0.85;
const LIT_RETRIES = 12;
const OPEN_SITE_FLOORS = 42;
const OPEN_SITE_FLOOR_STEP = 5;
const OPEN_SITE_WIDTH = 32;
const OPEN_SITE_HEIGHTS = 4;
const CARS_SLOWEST = 30;
const CARS_FASTER = 50;
const CARS_LANE = 7;
const CARS = { narrow: 35, wide: 65 } as const;

export type Building = {
  pull: CityPull;
  order: number;
  wave: number;
  row: number;
  x: number;
  z: number;
  radius: number;
  width: number;
  floors: number;
  columns: number;
  lit: ReadonlySet<number>;
  seed: number;
  light: number;
};

type Car = readonly [
  x: number,
  z: number,
  alongX: number,
  alongZ: number,
  offset: number,
  speed: number,
];
type Box = readonly [left: number, near: number, right: number, far: number];
type Road = readonly [x: number, z: number, toX: number, toZ: number];
type Plot = { repos: readonly string[]; box: Box };
type Seat = readonly [x: number, z: number];
type Cell = readonly [x: number, z: number, radius: number, angle: number];
type Item = { pull: CityPull; width: number; floors: number };
type Ground = { plots: Plot[]; roads: Road[]; seats: Map<CityPull, Seat> };
type Measure = { spacing: number; avenue: number; street: number; footprint: number };
type Spot = { readonly angle: number; readonly reach: number };
type Side = { back: number; span: number; spots: readonly Spot[] };
type Ring = Side & { measure: Measure; plaza: number };

export type City = {
  merged: readonly CityPull[];
  done: readonly Building[];
  wip: readonly Building[];
  all: readonly Building[];
  plots: readonly Plot[];
  roads: readonly Road[];
  facing: number;
  radius: number;
  cars: readonly Car[];
};

export const ease = (value: number): number => {
  const unit = Math.min(1, Math.max(0, value));
  return unit * unit * (SMOOTH_RISE - SMOOTH_FALL * unit);
};

export const risen = (building: Building, seconds: number): number => {
  if (building.pull.open) {
    const since = seconds - BUILD_SECONDS - OPEN_DELAY_SECONDS;
    return ease((since - building.order * OPEN_STAGGER_SECONDS) / OPEN_RISE_SECONDS);
  }
  return ease(seconds * RISE_PER_SECOND - building.wave);
};

const sum = (values: readonly number[]): number => values.reduce((total, one) => total + one, 0);

const around = (boxes: readonly Box[]): Box => [
  Math.min(...boxes.map((box) => box[0])),
  Math.min(...boxes.map((box) => box[1])),
  Math.max(...boxes.map((box) => box[2])),
  Math.max(...boxes.map((box) => box[3])),
];

const monthOf = ({ day }: CityPull) => day.slice(0, MONTH_LENGTH);

const repoOf = ({ pull }: Item) => pull.repo;

function groupsOf<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups];
}

const byName = ([a]: [string, unknown], [b]: [string, unknown]) => a.localeCompare(b);

const bySize = <T>(a: [string, T[]], b: [string, T[]]) => b[1].length - a[1].length || byName(a, b);

function monthsOf(merged: readonly CityPull[]): CityPull[] {
  return groupsOf(merged, monthOf)
    .sort(byName)
    .flatMap(([, pulls]) =>
      pulls.sort((a, b) => a.repo.localeCompare(b.repo) || a.day.localeCompare(b.day)),
    );
}

function scaleOf(pulls: readonly CityPull[], narrow: boolean): number {
  const natural = sum(pulls.map((pull) => (sizeOf(pull).width + SCALE_ALLEY) ** 2));
  return Math.min(
    SCALE_MOST,
    Math.max(SCALE_LEAST, Math.sqrt(SCALE[narrow ? 'narrow' : 'wide'] / Math.max(1, natural))),
  );
}

function itemOf(pull: CityPull, order: number, scale: number): Item {
  if (!pull.open) {
    const { width, floors } = sizeOf(pull);
    return { pull, width: width * scale, floors };
  }
  const floors = OPEN_SITE_FLOORS + (order % OPEN_SITE_HEIGHTS) * OPEN_SITE_FLOOR_STEP;
  return { pull, width: OPEN_SITE_WIDTH * scale, floors };
}

function districtsOf(items: readonly Item[]): Item[][] {
  const [largest, ...others] = groupsOf(items, repoOf).sort(bySize);
  if (!largest) return [];
  others.sort(byName);
  const small = others.flatMap(([, theirs]) => (theirs.length > FEW ? [] : theirs));
  const own = others.flatMap(([, theirs]) => (theirs.length > FEW ? [theirs] : []));
  if (small.length) own.push(small);
  return [largest[1], ...own];
}

function gridOf(count: number, { spacing }: Measure, margin: number = GRID_MARGIN): Cell[] {
  const half = Math.ceil(Math.sqrt(count)) + margin;
  const street = (spacing / GRID_SPACING) * GRID_STREET;
  const lines = Array.from({ length: half * 2 + 1 }, (_, at) => {
    const index = at - half;
    return index * spacing + Math.round(index / GRID_EVERY) * street;
  });
  return lines
    .flatMap((x) => lines.map((z): Cell => [x, z, Math.hypot(x, z), Math.atan2(z, x)]))
    .sort((a, b) => a[2] - b[2]);
}

function seat(ground: Ground, items: readonly Item[], cells: readonly (Seat | Cell)[]): void {
  for (const [at, item] of items.entries()) {
    const [x, z] = cells[at] as Seat | Cell;
    ground.seats.set(item.pull, [x, z]);
  }
}

function plotOf(items: readonly Item[], seats: Ground['seats']): Plot {
  const feet = items.map(({ pull, width }): Box => {
    const [x, z] = seats.get(pull) as Seat;
    return [x - width / 2, z - width / 2, x + width / 2, z + width / 2];
  });
  const repos = [...new Set(items.map((item) => item.pull.repo))];
  return { repos: repos.sort((a, b) => a.localeCompare(b)), box: around(feet) };
}

const polar = (radius: number, angle: number): Seat => [
  radius * Math.cos(angle),
  radius * Math.sin(angle),
];

const gapBetween = (a: Seat, b: Seat | Cell, { footprint }: Measure): number =>
  Math.hypot(
    Math.max(0, Math.abs(a[0] - b[0]) - footprint),
    Math.max(0, Math.abs(a[1] - b[1]) - footprint),
  );

function spotOf(spots: readonly Spot[], share: number): Spot {
  const along = share * (spots.length - 1);
  const [from, to] = [spots[Math.floor(along)] as Spot, spots[Math.ceil(along)] as Spot];
  const part = along % 1;
  return {
    angle: from.angle + (to.angle - from.angle) * part,
    reach: from.reach + (to.reach - from.reach) * part,
  };
}

function avenuesOf(centres: readonly Seat[], { plaza }: Ring): Road[] {
  const inTurn = [...centres].sort(([x, z], [toX, toZ]) => Math.atan2(z, x) - Math.atan2(toZ, toX));
  return inTurn.slice(1).map(([x, z], at) => {
    const [fromX, fromZ] = inTurn[at] as Seat;
    const [midX, midZ] = [(fromX + x) / 2, (fromZ + z) / 2];
    const angle = Math.atan2(midZ, midX);
    return [...polar(plaza, angle), ...polar(Math.hypot(midX, midZ), angle)];
  });
}

function seatVillages(
  ground: Ground,
  villages: readonly Item[][],
  ring: Ring,
): (cell: Cell) => boolean {
  const { measure, plaza, spots } = ring;
  const placed: { centre: Seat; disc: number }[] = [];
  const taken: Seat[] = [];
  for (const [at, village] of villages.entries()) {
    const lot = gridOf(village.length, measure, VILLAGE_MARGIN).slice(0, village.length);
    const disc = (lot.at(-1)?.[2] ?? 0) + measure.footprint * Math.SQRT1_2;
    const { angle, reach } = spotOf(
      spots,
      villages.length > 1 ? at / (villages.length - 1) : 1 / 2,
    );
    const crowded = ([x, z]: Seat) =>
      placed.some(
        (other) =>
          Math.hypot(x - other.centre[0], z - other.centre[1]) < disc + other.disc + measure.avenue,
      );
    let radius = plaza + disc + reach;
    while (crowded(polar(radius, angle))) radius += measure.spacing;
    const [atX, atZ] = polar(radius, angle);
    const own = lot.map(([x, z]): Seat => [x + atX, z + atZ]).sort((a, b) => a[1] - b[1]);
    const lowFirst = [...village].sort(
      (a, b) => Number(a.floors > ROUND_TALL) - Number(b.floors > ROUND_TALL),
    );
    seat(ground, lowFirst, own);
    placed.push({ centre: [atX, atZ], disc });
    taken.push(...own);
  }
  const centres = placed.map(({ centre }) => centre);
  ground.roads.push(...avenuesOf(centres, ring));
  const moat = measure.avenue * ROUND_MOAT;
  const reach = moat + measure.footprint;
  const [west, south, east, north] = around(
    taken.map(([x, z]): Box => [x - reach, z - reach, x + reach, z + reach]),
  );
  return (cell) =>
    cell[2] >= plaza &&
    (cell[0] < west ||
      cell[0] > east ||
      cell[1] < south ||
      cell[1] > north ||
      taken.every((other) => gapBetween(other, cell, measure) >= moat));
}

function wedgesOf(items: readonly Item[]): Item[][] {
  const least = Math.max(ROUND_WEDGE, items.length * ROUND_LEAST_WEDGE);
  const wedges: Item[][] = [];
  for (const [, month] of groupsOf(items, ({ pull }) => monthOf(pull))) {
    const open = wedges.at(-1);
    if (open && open.length < least) open.push(...month);
    else wedges.push([...month]);
  }
  const last = wedges.at(-1);
  if (wedges.length > 1 && last && last.length < least)
    wedges.at(-2)?.push(...(wedges.pop() ?? []));
  return wedges;
}

function offAxis(angle: number): number {
  const axis = Math.round(angle / QUARTER) * QUARTER;
  const aside = angle - axis;
  return Math.abs(aside) < ROUND_OFF_AXIS ? axis + (aside < 0 ? -1 : 1) * ROUND_OFF_AXIS : angle;
}

function firstFitting(
  offsets: readonly (readonly [Cell, number])[],
  most: number,
  fits: (radius: number, at: number) => boolean,
): Cell[] {
  const own: Cell[] = [];
  for (const [cell, at] of offsets) {
    if (own.length === most) break;
    if (fits(cell[2], at)) own.push(cell);
  }
  return own;
}

function seatRing(
  ground: Ground,
  items: readonly Item[],
  cells: readonly Cell[],
  { measure, plaza, back, span: widest }: Ring,
): boolean {
  const span = Math.min(widest, (items.length * measure.spacing) / plaza);
  const start = back + span / 2;
  const swept = (angle: number) => (((start - angle) % TURN) + TURN) % TURN;
  const offsets = cells
    .map((cell) => [cell, swept(cell[3])] as const)
    .filter(([, offset]) => offset <= span);
  const clear = (radius: number, angle: number) =>
    radius * Math.sin(Math.min(Math.PI / 2, angle)) >= measure.street;
  const even = offsets
    .slice(0, items.length)
    .map(([, offset]) => offset)
    .sort((a, b) => a - b);
  const borders = [0];
  let [taken, reach] = [0, plaza];
  for (const wedge of wedgesOf(items)) {
    const from = borders.at(-1) as number;
    taken += wedge.length;
    const to = taken < items.length ? start - offAxis(start - (even[taken] as number)) : span;
    const own = firstFitting(
      offsets,
      wedge.length,
      (radius, at) => at >= from && at <= to && clear(radius, at - from) && clear(radius, to - at),
    );
    if (own.length < wedge.length) return false;
    seat(ground, wedge, own);
    reach = Math.max(reach, own.at(-1)?.[2] ?? reach);
    borders.push(to);
  }
  for (const border of borders) {
    ground.roads.push([...polar(plaza, start - border), ...polar(reach, start - border)]);
  }
  return true;
}

function clipped([x, z, toX, toZ]: Road, standing: readonly Seat[], half: number): Road {
  const length = Math.hypot(toX - x, toZ - z) || 1;
  const [alongX, alongZ] = [(toX - x) / length, (toZ - z) / length];
  const reach = standing.reduce((most, [atX, atZ]) => {
    const ahead = (atX - x) * alongX + (atZ - z) * alongZ;
    const aside = Math.abs((atZ - z) * alongX - (atX - x) * alongZ);
    return aside < half && ahead > 0 ? Math.min(most, Math.max(0, ahead - half)) : most;
  }, length);
  return [x, z, x + alongX * reach, z + alongZ * reach];
}

function groundOf(
  items: readonly Item[],
  scale: number,
  { shift, ...side }: Side & { shift: number },
): Ground {
  const ground: Ground = { plots: [], roads: [], seats: new Map() };
  const [lead = [], ...villages] = districtsOf(items);
  const measure = {
    spacing: GRID_SPACING * scale,
    avenue: ROUND_AVENUE * scale,
    street: ROUND_MONTH_STREET * scale,
    footprint: WIDTH_MOST * scale,
  };
  const cells = gridOf(items.length, measure);
  const sites = lead.filter((item) => item.pull.open);
  seat(ground, sites, cells);
  const plaza = Math.max(
    ROUND_PLAZA * scale,
    (cells[sites.length - 1]?.[2] ?? 0) + measure.spacing,
  );
  const ring = { ...side, measure, plaza, span: villages.length ? side.span : TURN };
  const free = seatVillages(ground, villages, ring);
  const merged = lead.filter((item) => !item.pull.open);
  let margin: number = GRID_MARGIN;
  while (!seatRing(ground, merged, gridOf(items.length, measure, margin).filter(free), ring)) {
    margin *= 2;
  }
  const taken = [...ground.seats.values()];
  ground.roads = ground.roads
    .map((road) => clipped(road, taken, measure.footprint / 2))
    .map(([x, z, toX, toZ]) => [x, z + shift, toX, toZ + shift]);
  ground.seats = new Map([...ground.seats].map(([pull, [x, z]]) => [pull, [x, z + shift]]));
  ground.plots = [lead, ...villages]
    .filter((district) => district.length)
    .map((district) => plotOf(district, ground.seats));
  return ground;
}

function sizeOf(pull: CityPull) {
  const doublings = Math.log2(1 + pull.size + pull.files * LINES_PER_FILE);
  const span = FLOORS_TALLEST_AT_DOUBLINGS - FLOORS_SHORTEST_AT_DOUBLINGS;
  const reach = Math.min(1, Math.max(0, (doublings - FLOORS_SHORTEST_AT_DOUBLINGS) / span));
  const floors = Math.round(FLOORS_LEAST + (FLOORS_MOST - FLOORS_LEAST) * reach ** FLOORS_CURVE);
  const width = Math.max(
    WIDTH_LEAST,
    Math.min(WIDTH_MOST, WIDTH_BASE + doublings * WIDTH_PER_DIFF_DOUBLING),
  );
  return {
    floors,
    width,
    columns: width > WIDTH_THREE_COLUMNS_OVER ? MOST_COLUMNS : FEWEST_COLUMNS,
  };
}

type Random = () => number;

function randomFrom(start: number): Random {
  let seed = start;
  return () => {
    seed = (seed * RANDOM_FACTOR) % RANDOM_MODULUS;
    return seed / RANDOM_MODULUS;
  };
}

function litWindows(commits: number, slots: number, random: Random): Set<number> {
  const lit = new Set<number>();
  const count = Math.min(commits + LIT_EXTRA, slots * LIT_SHARE);
  for (let index = 0; index < count; index++) {
    let slot = Math.floor(random() * slots);
    for (let tries = 0; lit.has(slot) && tries <= LIT_RETRIES; tries++) {
      slot = Math.floor(random() * slots);
    }
    lit.add(slot);
  }
  return lit;
}

function builder(random: Random, seats: ReadonlyMap<CityPull, Seat>) {
  return ({ pull, width, floors }: Item, order: number, row: number): Building => {
    const [x, z] = seats.get(pull) as Seat;
    const { columns } = sizeOf(pull);
    const lit = litWindows(pull.commits, floors * columns * FACES_WITH_WINDOWS, random);
    const radius = Math.hypot(x, z);
    const place = { x, z, radius, width, floors, columns, lit };
    return { pull, order, row, ...place, seed: random(), wave: 0, light: 0 };
  };
}

export const finishedSeconds = (open: number): number =>
  BUILD_SECONDS +
  Math.max(
    FINISHED_AFTER_BUILD_SECONDS,
    OPEN_DELAY_SECONDS + (open - 1) * OPEN_STAGGER_SECONDS + OPEN_RISE_SECONDS,
  );

function traffic(random: Random, roads: readonly Road[], narrow: boolean): Car[] {
  const lengths = roads.map(([x, z, toX, toZ]) => Math.hypot(toX - x, toZ - z));
  const all = sum(lengths);
  const count = all && CARS[narrow ? 'narrow' : 'wide'];
  return Array.from({ length: count }, (_, index): Car => {
    let left = ((index + 1 / 2) / count) * all;
    let at = 0;
    while (left > (lengths[at] ?? all)) left -= lengths[at++] ?? 0;
    const [x, z, toX, toZ] = roads[at] as Road;
    const length = lengths[at] ?? 1;
    const way = index % 2 ? 1 : -1;
    const shift = (CARS_LANE * way) / length;
    const speed = ((CARS_SLOWEST + random() * CARS_FASTER) * way) / length;
    const start = [x - (toZ - z) * shift, z + (toX - x) * shift] as const;
    return [...start, toX - x, toZ - z, random(), speed];
  });
}

export function layout(pulls: readonly CityPull[], narrow: boolean): City {
  const random = randomFrom(RANDOM_SEED);
  const merged = monthsOf(pulls.filter((pull) => !pull.open));
  const open = pulls.filter((pull) => pull.open);
  const scale = scaleOf(pulls, narrow);
  const standing = merged.map((pull) => itemOf(pull, 0, scale));
  const waiting = open.map((pull, order) => itemOf(pull, order, scale));
  const screen = narrow ? 'narrow' : 'wide';
  const side = { ...ROUND[screen], shift: PLAZA_SHIFT[screen] };
  const { plots, roads, seats } = groundOf([...standing, ...waiting], scale, side);
  const make = builder(random, seats);
  const ranked = groupsOf(merged, (pull) => pull.repo).sort(bySize);
  const stepped = Number(ranked.length > 1);
  const lightOf = ({ repo }: CityPull) => stepped && (repo === ranked[0]?.[0] ? -1 : 1);
  const wip = waiting.map((item, order) => make(item, order, 0));
  const done = standing
    .map((item, order) => ({ item, order }))
    .reverse()
    .map(({ item, order }, row) => {
      const wave = (order / merged.length) * WAVE_STAGGER;
      return { ...make(item, order, row), wave, light: lightOf(item.pull) };
    });
  const finished = finishedSeconds(wip.length);
  return {
    merged,
    done,
    wip,
    all: [...wip, ...done],
    plots,
    roads,
    facing: OPENING_RESTING - OPENING_HEADING - finished * OPENING_TURN_PER_SECOND,
    radius: Math.max(0, ...done.map((building) => building.radius)),
    cars: traffic(random, roads, narrow),
  };
}
