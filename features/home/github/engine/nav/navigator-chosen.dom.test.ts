import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CityFile, readCity } from '@/features/home/github/model/city-record';
import published from '@/public/city.json';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installResizeObserver } from '@/tests/support/resize-observer';
import { installFakeWebgl } from '@/tests/support/webgl';
import { type Camera, project } from '../camera';
import { anchorOf } from '../card';
import { type CityParts, type Flown, mountCity } from '../city';
import type { Building } from '../layout';
import { navigator } from './navigator';

const data = readCity(published as unknown as CityFile).pulls;
const FLIGHT_MS = 4000;
const WIDE = { width: 1280, height: 640, floor: 520, narrow: false, centre: { x: 0.46, y: 0.46 } };
const NARROW = { width: 390, height: 560, floor: 340, narrow: true, centre: { x: 0.5, y: 0.34 } };
const SIZES = [
  ['1280x640', WIDE],
  ['390x560', NARROW],
] as const;
type Size = typeof WIDE;

function page(): CityParts {
  const root = document.createElement('div');
  const surface = document.createElement('div');
  const make = (tag: string) => root.appendChild(document.createElement(tag));
  surface.append(document.createElement('canvas'));
  root.append(surface);
  const range = document.createElement('input');
  range.type = 'range';
  root.append(range);
  document.body.append(root);
  return {
    root,
    range,
    layer: make('div'),
    line: make('i'),
    box: make('div'),
    head: make('div'),
    title: make('div'),
    foot: make('div'),
    said: make('output'),
  };
}

async function mounted(size: Size, motion = true) {
  installFakeWebgl(size);
  const sight = installIntersectionObserver();
  installResizeObserver();
  const moved: boolean[] = [];
  let scene: Flown | null = null;
  let cam: Camera | null = null;
  const nav = navigator(
    {
      moved: (away) => moved.push(away),
      moving: () => undefined,
      picked: () => undefined,
      framed: (_, aimed) => {
        cam = { ...aimed };
      },
      ready: (next) => {
        scene = next;
      },
    },
    () => !motion,
  );
  const parts = page();
  mountCity(parts, {
    pulls: data,
    checks: 360,
    until: '2026-12-26',
    locale: 'en-US',
    words: {
      open: 'open',
      soFar: ' so far',
      file: ' file',
      files: ' files',
      line: ' line',
      lines: ' lines',
    },
    narrow: () => size.narrow,
    motion: (apply) => {
      apply(motion);
      return () => undefined;
    },
    state: {},
    drive: nav.drive,
    room: (width) => ({ left: 0, top: 0, right: width, bottom: size.floor }),
    lens: (found, width, height) => ({
      ...found,
      centreX: width * size.centre.x,
      centreY: height * size.centre.y,
    }),
  });
  await vi.advanceTimersByTimeAsync(100);
  const [canvas] = sight.latest().observed;
  if (!canvas) throw new Error('nothing is observed');
  sight.intersectAll(canvas, true);
  await vi.advanceTimersByTimeAsync(FLIGHT_MS);
  const flown = () => scene as unknown as Flown;
  const view = () => cam as unknown as Camera;
  const inside = (building: Building) => {
    const { lens } = flown().view;
    const { x, y } = anchorOf(lens, view(), building);
    const reach = project(lens, view(), [building.x, 0, building.z], { x: 0, y: 0 });
    return reach > 0 && x >= 0 && x <= size.width && y >= 0 && y <= size.floor;
  };
  const choose = async (building: Building, wait = FLIGHT_MS) => {
    const { all } = flown().city;
    parts.range.value = String(all.length - 1 - all.indexOf(building));
    parts.range.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(wait);
  };
  const hidden = () => {
    const found = flown().city.all.find((building) => !inside(building));
    if (!found) throw new Error('every building is already in the picture');
    return found;
  };
  const mirrored = (building: Building) => {
    const { lens } = flown().view;
    const { x, y } = anchorOf(lens, view(), building);
    const reach = project(lens, view(), [building.x, 0, building.z], { x: 0, y: 0 });
    return reach <= 0 && x >= 0 && x <= size.width && y >= 0 && y <= size.floor;
  };
  const atEdge = (building: Building) => {
    const { x } = anchorOf(flown().view.lens, view(), building);
    return inside(building) && Math.min(x, size.width - x) < size.width * 0.05;
  };
  return {
    nav,
    moved,
    parts,
    view,
    inside,
    atEdge,
    mirrored,
    choose,
    hidden,
    city: () => flown().city,
  };
}

const spread = (all: readonly Building[]) => {
  const tallest = [...all].sort((a, b) => b.floors - a.floors)[0] as Building;
  const farthest = [...all].sort((a, b) => b.radius - a.radius)[0] as Building;
  const step = Math.floor(all.length / 24);
  return [tallest, farthest, ...all.filter((_, at) => at % step === 0)];
};

const named = ({ pull }: Building) => `${pull.repo}#${pull.number}`;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'performance',
      'Date',
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Home with the automatic tour paused', () => {
  it.each(SIZES)(
    'restores every camera value at %s after separate and combined moves',
    async (_name, size) => {
      const { nav, view } = await mounted(size, false);
      const start = { ...view() };
      const moves = [
        () => nav.turn(0.3, 0),
        () => nav.turn(0, -0.14),
        () => nav.approach(0.28),
        () => nav.slide(140, 0),
        () => nav.slide(0, 140),
      ];
      const move = async (act: () => void) => {
        const before = { ...view() };
        act();
        await vi.advanceTimersByTimeAsync(20);
        expect(view()).not.toEqual(before);
      };
      const returnHome = async () => {
        nav.home();
        await vi.advanceTimersByTimeAsync(20);
        expect(view()).toStrictEqual(start);
      };

      for (const act of moves) {
        await move(act);
        await returnHome();
      }
      for (const act of moves) await move(act);
      await returnHome();
    },
  );
});

describe('a building chosen with the slider of the city', () => {
  it.each(SIZES)('ends inside the picture at %s, anywhere in the city', async (_name, size) => {
    const { nav, choose, inside, city } = await mounted(size);
    nav.approach(1);
    await vi.advanceTimersByTimeAsync(FLIGHT_MS);
    const sample = spread(city().all);
    expect(sample.filter((one) => !inside(one)).length).toBeGreaterThan(sample.length / 4);
    const lost: string[] = [];
    for (const building of sample) {
      await choose(building);
      if (!inside(building)) lost.push(named(building));
    }
    expect(lost).toEqual([]);
  });

  it('is reached at once when motion is reduced', async () => {
    const { nav, choose, hidden, inside } = await mounted(WIDE, false);
    const building = hidden();
    await choose(building, 20);
    const reached = nav.pose();
    await vi.advanceTimersByTimeAsync(FLIGHT_MS);
    expect(nav.pose()).toEqual(reached);
    expect(inside(building)).toBe(true);
  });

  it('is flown to over several frames, in the same direction of view', async () => {
    const { nav, choose, hidden, inside, view } = await mounted(WIDE);
    const building = hidden();
    const turn = nav.pose()?.turn;
    await choose(building, 50);
    const early = nav.pose();
    await vi.advanceTimersByTimeAsync(FLIGHT_MS);
    expect(nav.pose()).not.toEqual(early);
    expect(nav.pose()?.turn).toBe(turn);
    expect(view().sinPitch).toBeCloseTo(Math.sin(-0.5), 1);
    expect(inside(building)).toBe(true);
  });

  it('ends the automatic tour when the camera flies to it', async () => {
    const { choose, hidden, moved, parts, view } = await mounted(WIDE);
    await choose(hidden());
    expect(moved.at(-1)).toBe(true);
    parts.range.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(100);
    const { heading } = view();
    await vi.advanceTimersByTimeAsync(FLIGHT_MS);
    expect(view().heading).toBe(heading);
  });

  it('moves nothing when it is already in the picture', async () => {
    const { nav, choose, inside, city } = await mounted(WIDE);
    const building = city().all.find(inside) as Building;
    const before = nav.pose();
    await choose(building);
    expect(nav.pose()).toEqual(before);
  });

  it('moves nothing when it is in the picture, close to an edge', async () => {
    const { nav, choose, atEdge, city } = await mounted(WIDE);
    nav.approach(1);
    await vi.advanceTimersByTimeAsync(FLIGHT_MS);
    const building = city().all.find(atEdge);
    if (!building) throw new Error('no building stands close to an edge');
    const before = nav.pose();
    await choose(building);
    expect(nav.pose()).toEqual(before);
  });

  it('is flown to when it is behind the camera, where its projection is mirrored', async () => {
    const { nav, choose, inside, mirrored, city } = await mounted(WIDE, false);
    let behind: Building | undefined;
    for (const near of spread(city().all)) {
      for (let heading = 0; heading < 2 * Math.PI && !behind; heading += Math.PI / 8) {
        nav.fly({ x: near.x, z: near.z, zoom: 0.36, pitch: -0.5, heading });
        await vi.advanceTimersByTimeAsync(40);
        behind = city().all.find(mirrored);
      }
      if (behind) break;
    }
    if (!behind) throw new Error('no building is mirrored into the picture');
    await choose(behind);
    expect(inside(behind)).toBe(true);
  });
});
