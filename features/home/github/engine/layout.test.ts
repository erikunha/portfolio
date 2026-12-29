import { describe, expect, it } from 'vitest';
import { type CityFile, readCity } from '@/features/home/github/model/city-record';
import type { CityPull } from '@/features/home/github/model/city-snapshot';
import published from '@/public/city.json';
import { opening } from '@/tests/support/city-picture';
import { pulls } from '@/tests/support/city-pulls';
import { aim, camera, lens, project } from './camera';
import {
  BUILD_SECONDS,
  type Building,
  FLOOR_HEIGHT,
  finishedSeconds,
  layout,
  PLAZA_SHIFT,
  risen,
} from './layout';

const TALLEST_SITE = 60;
const AVENUE_PER_INNER_GAP = 3;
const NEIGHBOURHOOD_REACH = 300;
const PLAZA_LEAST = 90;
const CAR_CLEARANCE = 0.25;
const LEAST_WEDGE = 24;
const MOST_OPEN_TURN = (Math.PI * 2) / 3;
const ROUNDING = 0.001;

const places = (count: number) =>
  new Set(layout(pulls(count), false).done.map(({ x, z }) => `${x}:${z}`)).size;

describe('city layout', () => {
  it('gives every pull request its own place, also past the first grid', () => {
    expect(places(500)).toBe(500);
    expect(places(2600)).toBe(2600);
  });

  type Counts = readonly (readonly [repo: string, count: number])[];
  type Box = readonly [left: number, near: number, right: number, far: number];
  const MONTHS = 8;
  const DAYS = 28;

  const spread = (counts: Counts): CityPull[] => {
    const [template] = pulls(1);
    if (!template) throw new Error('no pull request to copy');
    return counts
      .flatMap(([repo, count]) => Array.from({ length: count }, (_, index) => ({ repo, index })))
      .map(({ repo, index }, number) => ({
        ...template,
        repo,
        number,
        size: (index * 137) % 4000,
        files: (index * 7) % 40,
        day: `2026-${String(5 + (index % MONTHS)).padStart(2, '0')}-${String(1 + (index % DAYS)).padStart(2, '0')}`,
      }))
      .sort((a, b) => a.day.localeCompare(b.day) || a.number - b.number);
  };

  const yearPulls = () => readCity(published as unknown as CityFile).pulls;

  const named = (many: number, count: number) =>
    Array.from({ length: many }, (_, at) => [`repo-${at + 10}`, count] as const);

  const CITIES: readonly (readonly [name: string, data: () => readonly CityPull[]])[] = [
    ['the published year', yearPulls],
    ['one repository', () => spread([['portfolio', 300]])],
    [
      'six repositories',
      () =>
        spread([
          ['portfolio', 537],
          ['ledgerlens', 40],
          ['vault-of-loci', 38],
          ['VisionLens', 18],
          ['opensource-br', 1],
          ['devopsdays-web', 1],
        ]),
    ],
    ['twenty repositories', () => spread(named(20, 30))],
    ['one huge and many tiny', () => spread([['portfolio', 600], ...named(19, 1)])],
    ['sixty repositories', () => spread([['portfolio', 600], ...named(60, 8)])],
    [
      'a few pull requests',
      () =>
        spread([
          ['a', 3],
          ['b', 2],
        ]),
    ],
  ];

  const clearance = (a: Building, b: Building) => {
    const half = (a.width + b.width) / 2;
    return Math.hypot(
      Math.max(0, Math.abs(a.x - b.x) - half),
      Math.max(0, Math.abs(a.z - b.z) - half),
    );
  };

  const grouped = (done: readonly Building[], by: (building: Building) => string) => {
    const groups = new Map<string, Building[]>();
    for (const building of done) {
      groups.set(by(building), [...(groups.get(by(building)) ?? []), building]);
    }
    return [...groups];
  };

  type City = ReturnType<typeof layout>;

  const villagesOf = ({ done, plots }: City) =>
    plots.map((plot) => ({
      plot,
      own: done.filter((one) => plot.repos.includes(one.pull.repo)),
    }));

  const widestCrossing = (own: readonly Building[]) => {
    const left = new Map(own.slice(1).map((one) => [one, clearance(one, own[0] as Building)]));
    let widest = 0;
    while (left.size) {
      const [next, gap] = [...left].reduce((a, b) => (b[1] < a[1] ? b : a));
      widest = Math.max(widest, gap);
      left.delete(next);
      for (const [one, known] of left) left.set(one, Math.min(known, clearance(one, next)));
    }
    return widest;
  };

  const narrowestBetween = (villages: readonly (readonly Building[])[]) => {
    let least = Number.POSITIVE_INFINITY;
    for (const [at, own] of villages.entries()) {
      for (const other of villages.slice(at + 1).flat()) {
        for (const one of own) least = Math.min(least, clearance(one, other));
      }
    }
    return least;
  };

  const within = (one: Building, [left, near, right, far]: Box) =>
    one.x - one.width / 2 >= left - ROUNDING &&
    one.x + one.width / 2 <= right + ROUNDING &&
    one.z - one.width / 2 >= near - ROUNDING &&
    one.z + one.width / 2 <= far + ROUNDING;

  const circleOf = (own: readonly Building[]) => {
    const x = own.reduce((total, one) => total + one.x, 0) / own.length;
    const z = own.reduce((total, one) => total + one.z, 0) / own.length;
    const away = (one: Building) => Math.hypot(one.x - x, one.z - z);
    return { away, reach: Math.max(...own.map(away)) };
  };

  const smaller = (city: City) =>
    villagesOf(city)
      .sort((a, b) => b.own.length - a.own.length)
      .slice(1);

  const widestTurn = (angles: readonly number[]) => {
    const sorted = [...angles].sort((a, b) => a - b);
    return Math.max(
      ...sorted.map((angle, at) => (sorted[at + 1] ?? (sorted[0] ?? 0) + Math.PI * 2) - angle),
    );
  };

  describe.each([
    ['wide', false],
    ['narrow', true],
  ])('on a %s screen', (_screen, narrow) => {
    const cityOf = (data: () => readonly CityPull[]) => layout(data(), narrow);
    const plaza = PLAZA_SHIFT[narrow ? 'narrow' : 'wide'];
    const several = CITIES.filter(([name]) => name !== 'one repository');

    it.each(CITIES)('of %s gives every pull request its own place', (_name, data) => {
      const { done } = cityOf(data);
      expect(done).toHaveLength(data().filter((pull) => !pull.open).length);
      expect(new Set(done.map(({ x, z }) => `${x}:${z}`)).size).toBe(done.length);
    });

    it.each(CITIES)('of %s never lets two buildings touch', (_name, data) => {
      const { all } = cityOf(data);
      const touching = all.filter((one, at) =>
        all.slice(at + 1).some((other) => clearance(one, other) <= 0),
      );
      expect(touching.map(({ pull }) => pull.number)).toEqual([]);
    });

    it.each(several)(
      'of %s parts the villages by three times the widest gap inside one',
      (_name, data) => {
        const villages = villagesOf(cityOf(data)).map(({ own }) => own);
        const inside = Math.max(...villages.map(widestCrossing));
        expect(narrowestBetween(villages) / inside).toBeGreaterThanOrEqual(AVENUE_PER_INNER_GAP);
      },
    );

    it.each(CITIES)('of %s stands every building in its own village only', (_name, data) => {
      const city = cityOf(data);
      for (const { repo } of city.all.map(({ pull }) => pull)) {
        expect(city.plots.filter((plot) => plot.repos.includes(repo))).toHaveLength(1);
      }
      for (const { plot, own } of villagesOf(city)) {
        expect(own.filter((one) => !within(one, plot.box))).toEqual([]);
      }
      for (const { plot, own } of smaller(city)) {
        const { away, reach } = circleOf(own);
        const strangers = city.done.filter(
          (one) => !plot.repos.includes(one.pull.repo) && away(one) <= reach,
        );
        expect(strangers, plot.repos.join()).toEqual([]);
      }
    });

    it.each(CITIES)('of %s keeps the plaza clear of merged work', (_name, data) => {
      const inside = cityOf(data).done.filter(({ x, z }) => Math.hypot(x, z - plaza) < PLAZA_LEAST);
      expect(inside.map(({ pull }) => pull.number)).toEqual([]);
    });

    it.each(CITIES)('of %s turns the months around the largest repository', (_name, data) => {
      const [main] = villagesOf(cityOf(data)).sort((a, b) => b.own.length - a.own.length);
      const own = main?.own ?? [];
      const angleOf = (buildings: readonly Building[]) =>
        Math.atan2(
          buildings.reduce((total, { x, z }) => total + Math.sin(Math.atan2(z - plaza, x)), 0),
          buildings.reduce((total, { x, z }) => total + Math.cos(Math.atan2(z - plaza, x)), 0),
        );
      const angles = grouped(own, ({ pull }) => pull.day.slice(0, 7))
        .filter(([, theirs]) => theirs.length >= Math.max(LEAST_WEDGE, own.length / 10))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, theirs]) => angleOf(theirs));
      const turns = angles
        .slice(1)
        .map((angle, at) => ((angles[at] ?? 0) - angle + Math.PI * 2) % (Math.PI * 2));
      expect(turns.reduce((total, turn) => total + turn, 0)).toBeLessThan(Math.PI * 2);
    });

    it.each(CITIES)('of %s stands around the plaza, within its own reach', (_name, data) => {
      const city = cityOf(data);
      expect(city.radius).toBe(Math.max(...city.done.map(({ x, z }) => Math.hypot(x, z))));
      if (city.done.length < 100) return;
      const turns = city.done.map(({ x, z }) => Math.atan2(z - plaza, x));
      expect(widestTurn(turns)).toBeLessThan(MOST_OPEN_TURN);
    });

    it.each(CITIES)('of %s drives no car through the middle of a building', (_name, data) => {
      const city = cityOf(data);
      expect(city.cars.length).toBeGreaterThan(0);
      const hit = city.cars.filter(([x, z, alongX, alongZ]) =>
        city.done.some((one) => {
          const share = Math.max(
            0,
            Math.min(
              1,
              ((one.x - x) * alongX + (one.z - z) * alongZ) / (alongX ** 2 + alongZ ** 2),
            ),
          );
          const away = Math.hypot(one.x - x - share * alongX, one.z - z - share * alongZ);
          return away < one.width * CAR_CLEARANCE;
        }),
      );
      expect(hit).toEqual([]);
    });
  });

  it.each([false, true])('keeps the villages in one order when sizes cross (%s)', (narrow) => {
    const order = (ledger: number, vault: number) =>
      layout(
        spread([
          ['portfolio', 537],
          ['ledgerlens', ledger],
          ['vault-of-loci', vault],
          ['VisionLens', 18],
        ]),
        narrow,
      )
        .plots.slice(1)
        .sort((a, b) => a.box[0] - b.box[0])
        .map(({ repos }) => repos.join());
    expect(order(38, 40)).toEqual(order(40, 38));
  });

  const SHAPES: readonly (readonly [repos: number, each: number, lead: number])[] = [
    [1, 1, 0],
    [2, 1, 0],
    [2, 40, 0],
    [61, 1, 0],
    [61, 8, 0],
    [61, 8, 600],
    [200, 1, 0],
    [200, 5, 0],
    [200, 5, 3],
    [200, 4, 900],
  ];

  describe.each(SHAPES)('with %i repositories of %i and %i in one more', (repos, each, lead) => {
    const data = spread([...named(repos, each), ...(lead ? [['portfolio', lead] as const] : [])]);
    const waiting = data.map((pull, at) => ({ ...pull, open: at % 7 === 0 }));

    it.each([
      ['wide', false],
      ['narrow', true],
    ])('gives every pull request a finite place of its own (%s)', (_screen, narrow) => {
      for (const set of [data, waiting]) {
        const { all, roads, cars } = layout(set, narrow);
        expect(all).toHaveLength(set.length);
        expect(new Set(all.map(({ x, z }) => `${x}:${z}`)).size).toBe(set.length);
        expect([...roads, ...cars].flat().filter((value) => !Number.isFinite(value))).toEqual([]);
      }
    });
  });

  it('puts the repositories of three pull requests or fewer on one lot', () => {
    const data = spread([
      ['portfolio', 100],
      ['a', 3],
      ['b', 1],
      ['c', 2],
      ['d', 20],
    ]);
    const lots = layout(data, false).plots.map(({ repos }) => repos.join());
    expect(lots.sort()).toEqual(['a,b,c', 'd', 'portfolio']);
  });

  it('builds an open pull request on the ground of its repository', () => {
    const open = spread([['ledgerlens', 1]]).map((pull) => ({ ...pull, open: true }));
    const city = layout([...yearPulls().filter((pull) => !pull.open), ...open], false);
    const [site] = city.wip;
    const plot = city.plots.find(({ repos }) => repos.includes('ledgerlens'));
    if (!(site && plot)) throw new Error('no site');
    const [left, near, right, far] = plot.box;
    expect(site.x).toBeGreaterThan(left);
    expect(site.x).toBeLessThan(right);
    expect(site.z).toBeGreaterThan(near);
    expect(site.z).toBeLessThan(far);
  });

  it('places the same data the same way', () => {
    const data = pulls(60, 2);
    expect(layout(data, false)).toEqual(layout(data, false));
  });

  it('stands an open pull request even when its category has nothing merged', () => {
    expect(layout(pulls(1, 3), false).wip).toHaveLength(3);
    expect(layout(pulls(0, 2), false).wip).toHaveLength(2);
  });

  it('gives every open pull request a site that no other one stands on', () => {
    const { wip } = layout(pulls(60, 14), false);
    const overlapping = wip.flatMap((one, index) =>
      wip
        .slice(index + 1)
        .filter(
          (other) => Math.abs(one.x - other.x) < one.width && Math.abs(one.z - other.z) < one.width,
        ),
    );
    expect(overlapping).toEqual([]);
    expect(Math.max(...wip.map((building) => building.floors))).toBeLessThan(TALLEST_SITE);
  });

  it('lists open pull requests first, then merged from newest to oldest', () => {
    const { all } = layout(pulls(3, 2), false);
    expect(all.map(({ pull }) => pull.number)).toEqual([4, 5, 3, 2, 1]);
  });

  it('raises the whole city in one wave that is complete at 1.8 seconds', () => {
    const { done } = layout(pulls(200), false);
    expect(done.every((building) => risen(building, 0) === 0)).toBe(true);
    expect(done.every((building) => risen(building, 0.9) > 0)).toBe(true);
    expect(done.every((building) => risen(building, 1.8) === 1)).toBe(true);
    const inOrder = [...done].sort((a, b) => a.order - b.order).map((one) => risen(one, 0.9));
    expect(inOrder).toEqual([...inOrder].sort((a, b) => b - a));
    expect(inOrder.at(0)).toBeGreaterThan(inOrder.at(-1) ?? 1);
  });

  it('raises the open ones after the build and is finished within four seconds', () => {
    const [waiting] = layout(pulls(20, 1), false).wip;
    if (!waiting) throw new Error('no building');
    expect(risen(waiting, BUILD_SECONDS)).toBe(0);
    expect(risen(waiting, finishedSeconds(1))).toBe(1);
    expect(finishedSeconds(1)).toBeLessThanOrEqual(4);
  });
});

describe('the opening picture of the published city', () => {
  const screens = [
    { name: '1728x857', width: 1728, height: 800, narrow: false, total: 39.4, bottom: 37.2 },
    { name: '1280x800', width: 1280, height: 750, narrow: false, total: 38, bottom: 31.2 },
    { name: '390x844', width: 390, height: 680, narrow: true, total: 37.3, bottom: 38.8 },
  ] as const;
  const SEEN = 0.7;
  const data = readCity(published as unknown as CityFile).pulls;

  const resting = (screen: (typeof screens)[number]) => {
    const city = layout(data, screen.narrow);
    const small = [...new Set(city.done.map(({ pull }) => pull.repo))]
      .filter((repo) => repo !== 'portfolio')
      .map((repo) => city.done.filter(({ pull }) => pull.repo === repo));
    return { picture: opening(city, screen), small };
  };

  it.each(screens)('shows the tops of most of every smaller repository at $name', (screen) => {
    const { picture, small } = resting(screen);
    for (const buildings of small) {
      expect(picture.topsSeen(buildings), buildings[0]?.pull.repo).toBeGreaterThanOrEqual(SEEN);
    }
  });

  it.each(screens)('covers $total percent of the picture with buildings at $name', (screen) => {
    const { total, bottom } = resting(screen).picture.covered();
    expect(total).toBeGreaterThanOrEqual(screen.total);
    expect(bottom).toBeGreaterThanOrEqual(screen.bottom);
  });
});

describe('the opening composition of the published city', () => {
  type Rect = readonly [left: number, top: number, right: number, bottom: number];
  const screens = [
    {
      name: '1280x800',
      width: 1280,
      height: 720,
      narrow: false,
      centre: [0.46, 0.46],
      title: [68, 39, 380, 149],
      panel: [775, 413, 1212, 700],
    },
    {
      name: '1728x1000',
      width: 1728,
      height: 755,
      narrow: false,
      centre: [0.46, 0.46],
      title: [292, 39, 604, 149],
      panel: [999, 448, 1436, 735],
    },
    {
      name: '390x844',
      width: 390,
      height: 700,
      narrow: true,
      centre: [0.5, 0.34],
      title: [20, 12, 230, 95],
      panel: [20, 475, 370, 696],
    },
  ] as const;
  const desktops = screens.filter((screen) => !screen.narrow);
  const data = readCity(published as unknown as CityFile).pulls;
  const meets = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

  const opened = (screen: (typeof screens)[number]) => {
    const city = layout(data, screen.narrow);
    const view = lens(screen.width, screen.height, screen.narrow);
    view.centreX = screen.width * screen.centre[0];
    view.centreY = screen.height * screen.centre[1];
    const cam = camera();
    aim(cam, finishedSeconds(city.wip.length), city.facing);
    const at = (x: number, y: number, z: number) => {
      const spot = { x: 0, y: 0 };
      project(view, cam, [x, y, z], spot);
      return spot;
    };
    const main = city.plots.find(({ repos }) => repos.includes('portfolio'));
    if (!main) throw new Error('no largest plot');
    return { city, at, main, small: city.plots.filter((plot) => plot !== main) };
  };

  it.each([false, true])(
    'keeps the open pull request with the largest repository (%s)',
    (narrow) => {
      const city = layout(data, narrow);
      const [left, near, right, far] = city.plots.find(({ repos }) => repos.includes('portfolio'))
        ?.box ?? [0, 0, 0, 0];
      for (const { x, z } of city.wip) {
        expect(x > left && x < right && z > near && z < far).toBe(true);
      }
    },
  );

  it.each(desktops)('keeps the front edge of the largest plate in the frame at $name', (screen) => {
    const { at, main } = opened(screen);
    const [left, near, right] = main.box;
    const seen = Array.from({ length: 101 }, (_, step) =>
      at(left + ((right - left) * step) / 100, 0, near),
    ).filter(
      ({ x, y }) =>
        x > 0 &&
        x < screen.width &&
        y > 0 &&
        y < screen.height &&
        !meets([x, y, x, y], screen.panel) &&
        !meets([x, y, x, y], screen.title),
    );
    expect(seen.length).toBeGreaterThan(10);
  });

  it.each(screens)('opens the smaller repositories towards the camera at $name', (screen) => {
    const { small } = opened(screen);
    const plaza = PLAZA_SHIFT[screen.narrow ? 'narrow' : 'wide'];
    for (const { repos, box } of small) {
      expect((box[1] + box[3]) / 2, repos.join()).toBeLessThan(plaza);
    }
  });

  it('keeps the middle of each smaller repository clear on a phone', () => {
    const [screen] = screens.filter(({ narrow }) => narrow);
    if (!screen) throw new Error('no phone screen');
    const { at, small } = opened(screen);
    for (const { repos, box } of small.filter((plot) => plot.repos.length === 1)) {
      const [left, near, right, far] = box;
      const { x, y } = at((left + right) / 2, 0, (near + far) / 2);
      const spot: Rect = [x, y, x, y];
      expect(x > 0 && x < screen.width && y > 0 && y < screen.height, repos.join()).toBe(true);
      expect(meets(spot, screen.title) || meets(spot, screen.panel), repos.join()).toBe(false);
    }
  });

  type Foot = readonly { x: number; y: number }[];

  const toEdge = (point: Foot[number], from: Foot[number], to: Foot[number]) => {
    const [across, down] = [to.x - from.x, to.y - from.y];
    const along = (point.x - from.x) * across + (point.y - from.y) * down;
    const share = Math.max(0, Math.min(1, along / (across * across + down * down)));
    return Math.hypot(point.x - from.x - share * across, point.y - from.y - share * down);
  };

  const gapOf = (one: Foot, other: Foot) =>
    Math.min(
      ...[
        [one, other],
        [other, one],
      ].flatMap(([points = [], edges = []]) =>
        points.flatMap((point) =>
          edges.map((from, at) => toEdge(point, from, edges[(at + 1) % edges.length] ?? from)),
        ),
      ),
    );

  it.each(screens)('parts the villages by three inner gaps or more at $name', (screen) => {
    const { city, at } = opened(screen);
    const standing = city.done.map((building) => {
      const half = building.width / 2;
      const [left, right] = [building.x - half, building.x + half];
      const [near, far] = [building.z - half, building.z + half];
      return {
        building,
        lot: city.plots.findIndex(({ repos }) => repos.includes(building.pull.repo)),
        foot: [at(left, 0, near), at(right, 0, near), at(right, 0, far), at(left, 0, far)],
      };
    });
    let [inner, avenue] = [0, Number.POSITIVE_INFINITY];
    for (const one of standing) {
      let closest = Number.POSITIVE_INFINITY;
      for (const other of standing) {
        const away = Math.hypot(
          one.building.x - other.building.x,
          one.building.z - other.building.z,
        );
        if (other === one || away > NEIGHBOURHOOD_REACH) continue;
        const gap = gapOf(one.foot, other.foot);
        if (other.lot === one.lot) closest = Math.min(closest, gap);
        else avenue = Math.min(avenue, gap);
      }
      if (Number.isFinite(closest)) inner = Math.max(inner, closest);
    }
    expect(city.plots).toHaveLength(5);
    expect(avenue / inner).toBeGreaterThanOrEqual(AVENUE_PER_INNER_GAP);
  });

  const cornersOf = (
    { at }: ReturnType<typeof opened>,
    { x, z, width }: Building,
    height: number,
  ): Rect => {
    const half = width / 2;
    const spots = [-half, half].flatMap((east) =>
      [-half, half].map((north) => at(x + east, height, z + north)),
    );
    const across = spots.map((spot) => spot.x);
    const down = spots.map((spot) => spot.y);
    return [Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)];
  };

  it.each(screens)('keeps the roofs of the small villages off the overlays at $name', (screen) => {
    const picture = opened(screen);
    const covered = picture.city.done
      .filter(({ pull }) => !picture.main.repos.includes(pull.repo))
      .filter((building) => {
        const roof = cornersOf(picture, building, building.floors * FLOOR_HEIGHT);
        return meets(roof, screen.title) || meets(roof, screen.panel);
      });
    expect(covered.map(({ pull }) => `${pull.repo} ${pull.number}`)).toEqual([]);
  });

  it.each([760, 860, 1000])('keeps the picture as wide as the window %i px tall', (height) => {
    const [desktop] = desktops;
    if (!desktop) throw new Error('no desktop');
    const { city, at } = opened({ ...desktop, height } as unknown as typeof desktop);
    const small = city.done.filter(({ pull }) => pull.repo.endsWith('vault-of-loci'));
    const cut = small.filter(({ x, z, floors }) => at(x, floors * FLOOR_HEIGHT, z).x < 0);
    expect(small.length).toBeGreaterThan(0);
    expect(cut.map(({ pull }) => pull.number)).toEqual([]);
  });

  it.each(screens)('keeps the village of the few pull requests whole at $name', (screen) => {
    const picture = opened(screen);
    const [few] = picture.small.filter(({ repos }) => repos.length > 1);
    const own = picture.city.done.filter(({ pull }) => few?.repos.includes(pull.repo));
    expect(own.length).toBeGreaterThan(1);
    for (const building of own) {
      for (const height of [0, building.floors * FLOOR_HEIGHT]) {
        const [left, top, right, bottom] = cornersOf(picture, building, height);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(screen.width);
        expect(bottom).toBeLessThanOrEqual(screen.height);
      }
    }
  });

  it.each(desktops)('keeps the open pull request off the title and panel at $name', (screen) => {
    const { city, at } = opened(screen);
    for (const { x, z, floors } of city.wip) {
      const top = at(x, floors * FLOOR_HEIGHT, z);
      const foot = at(x, 0, z);
      const seen: Rect = [
        Math.min(top.x, foot.x),
        Math.min(top.y, foot.y),
        Math.max(top.x, foot.x),
        Math.max(top.y, foot.y),
      ];
      expect(seen[0] > 0 && seen[2] < screen.width && seen[1] > 0 && seen[3] < screen.height).toBe(
        true,
      );
      expect(meets(seen, screen.title)).toBe(false);
    }
  });
});

describe('the light of each repository', () => {
  const lights = (repos: readonly string[]) => {
    const data = pulls(repos.length).map((pull, at) => ({ ...pull, repo: repos[at] ?? '' }));
    const { done } = layout(data, false);
    return Object.fromEntries(done.map(({ pull, light }) => [pull.repo, light]));
  };

  it('steps the largest repository of the data down and the others up', () => {
    expect(lights(['a', 'b', 'b', 'b', 'c'])).toEqual({ a: 1, b: -1, c: 1 });
    expect(lights(['a', 'a', 'a', 'b', 'c'])).toEqual({ a: -1, b: 1, c: 1 });
  });

  it('leaves a single repository as it is', () => {
    expect(lights(['a', 'a', 'a'])).toEqual({ a: 0 });
  });
});

describe('building height', () => {
  const SIZES = [0, 1, 2, 5, 10, 24, 50, 100, 500, 1000, 5000, 20_000, 100_000, 1_000_000];
  const SHORTEST = 3;
  const TALLEST = 42;

  const floorsOf = (change: Partial<CityPull>): number => {
    const [pull] = pulls(1);
    if (!pull) throw new Error('no pull request');
    const [building] = layout([{ ...pull, ...change }], false).done;
    if (!building) throw new Error('no building');
    return building.floors;
  };

  it('never drops when a pull request changes more lines or more files', () => {
    const grid = SIZES.map((size) => SIZES.map((files) => floorsOf({ size, files })));
    grid.forEach((row, lines) => {
      expect(row).toEqual([...row].sort((a, b) => a - b));
      row.forEach((floors, files) => {
        expect(floors).toBeGreaterThanOrEqual(grid[lines - 1]?.[files] ?? SHORTEST);
        expect(floors).toBeLessThanOrEqual(TALLEST);
      });
    });
    expect(grid[0]?.[0]).toBe(SHORTEST);
    expect(grid.at(-1)?.at(-1)).toBe(TALLEST);
  });

  it('does not depend on commits', () => {
    const plain = floorsOf({ size: 400, files: 6, commits: 1 });
    expect(floorsOf({ size: 400, files: 6, commits: 900 })).toBe(plain);
  });

  it('is taller for a hundred files than for five with the same lines', () => {
    expect(floorsOf({ size: 200, files: 100 })).toBeGreaterThan(floorsOf({ size: 200, files: 5 }));
  });

  it('orders the published city by the size of the diff', () => {
    const { done } = layout(readCity(published as unknown as CityFile).pulls, false);
    const diff = ({ pull }: Building) => pull.size + pull.files * 20;
    expect(done.every(({ pull }) => Number.isInteger(pull.files))).toBe(true);
    const bySize = [...done].sort((a, b) => diff(a) - diff(b) || a.floors - b.floors);
    const floors = bySize.map((building) => building.floors);
    expect(floors).toEqual([...floors].sort((a, b) => a - b));
    expect(floors.at(-1)).toBeGreaterThan(floors[0] ?? TALLEST);
  });
});

it('builds a city whose largest repository has nothing merged yet', () => {
  const waiting = pulls(120).map((pull) => ({ ...pull, repo: 'portfolio', open: true }));
  const data = [...waiting, ...pulls(5).map((pull) => ({ ...pull, repo: 'ledgerlens' }))];
  expect(layout(data, false).wip).toHaveLength(waiting.length);
});
