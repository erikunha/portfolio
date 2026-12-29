import { describe, expect, it, vi } from 'vitest';
import { type CityFile, readCity } from '@/features/home/github/model/city-record';
import published from '@/public/city.json';
import { pulls } from '@/tests/support/city-pulls';
import { type Camera, lens } from './camera';
import { anchorOf } from './card';
import { framePainter, type Pilot } from './frame';
import type { Shot, View } from './gl';
import { type Building, type City, layout } from './layout';
import type { Play } from './loop';
import { navigator } from './nav/navigator';
import type { Pointer } from './pick';

const city = layout(pulls(40, 1), false);
const stageOf = (width: number, height: number, narrow: boolean, floor: number) => ({
  lens: lens(width, height, narrow),
  width,
  floor,
});
const stage = stageOf(1280, 750, false, 460);

function painted(change: Partial<Pointer>, pilot?: Pilot) {
  const shots: { heading: number; pitch: number }[] = [];
  const counted: number[] = [];
  const play: Play = {
    clock: 0,
    held: 0,
    previous: 0,
    step: -1,
    on: true,
    seen: true,
    begun: true,
  };
  const input: Pointer = {
    x: -1,
    y: -1,
    drag: 0,
    tilt: 0,
    taken: false,
    down: false,
    moved: 0,
    hot: null,
    was: null,
    aim: () => null,
    ...change,
  };
  const paint = framePainter({
    canvas: { style: {} } as HTMLCanvasElement,
    city,
    stage,
    gpu: {
      live: () => true,
      coarsen: () => undefined,
      build: async () => undefined,
      stop: () => undefined,
      draw: ({ cam }: Shot) => shots.push({ heading: cam.heading, pitch: cam.sinPitch }),
    },
    pick: () => null,
    showCard: () => undefined,
    input,
    play,
    count: (built) => counted.push(built),
    pilot,
  });
  for (const clock of [200, 1000]) {
    play.clock = clock;
    paint();
  }
  const [first, later] = shots;
  if (!(first && later)) throw new Error('nothing was painted');
  return { first, later, counted };
}

function played(clocks: readonly number[], hover: (clock: number) => boolean = () => false) {
  const counted: number[] = [];
  const shown: (number | null)[] = [];
  const play: Play = {
    clock: 0,
    held: 0,
    previous: 0,
    step: -1,
    on: true,
    seen: true,
    begun: true,
  };
  const [pointed = null] = city.done;
  const input: Pointer = {
    x: -1,
    y: -1,
    drag: 0,
    tilt: 0,
    taken: false,
    down: false,
    moved: 0,
    hot: null,
    was: null,
    aim: () => null,
  };
  let hovering = false;
  const paint = framePainter({
    canvas: { style: {} } as HTMLCanvasElement,
    city,
    stage,
    gpu: {
      live: () => true,
      coarsen: () => undefined,
      build: async () => undefined,
      stop: () => undefined,
      draw: () => undefined,
    },
    pick: () => (hovering ? pointed : null),
    showCard: (building) => shown.push(building?.pull.number ?? null),
    input,
    play,
    count: (built) => counted.push(built),
  });
  for (const clock of clocks) {
    hovering = hover(clock);
    input.hot = hovering ? pointed : null;
    play.clock = clock;
    paint();
  }
  return { counted, shown };
}

const TOTAL = city.done.length;
const FRAMES = Array.from({ length: 61 }, (_, frame) => frame * 33);

describe('city numbers and tour', () => {
  it('count up to the total by 1.8 seconds, slowing at the end and never past it', () => {
    const { counted } = played([0, ...FRAMES, 1800]);
    expect(counted.at(0)).toBe(0);
    expect(counted.at(-1)).toBe(TOTAL);
    expect(Math.max(...counted)).toBe(TOTAL);
    expect(counted).toEqual([...counted].sort((a, b) => a - b));
    expect(played([900]).counted[0]).toBeGreaterThan(TOTAL * 0.7);
  });

  it('keep counting while the pointer rests on a building', () => {
    expect(played([0, 900, 1800], () => true).counted.at(-1)).toBe(TOTAL);
  });

  it('hold the tour while a building is chosen', () => {
    const clocks = Array.from({ length: 200 }, (_, frame) => frame * 100);
    const free = played(clocks).shown;
    const held = played(clocks, (clock) => clock >= 4000 && clock < 11_000).shown;
    expect(free.at(120)).not.toBe(free.at(50));
    expect(held.at(120)).toBe(free.at(50));
  });
});

describe('city frame', () => {
  it('moves the camera by itself until a person takes it', () => {
    const { first, later } = painted({});
    expect(later.heading).toBeGreaterThan(first.heading);
    expect(later.pitch).toBeLessThan(first.pitch);
  });

  it('tells the pilot about a frame once its camera is aimed', () => {
    const told: number[] = [];
    let turns = 0;
    const { first, later } = painted(
      {},
      {
        steer: () => {
          turns += 1;
        },
        framed: (cam) => told.push(cam.heading),
      },
    );
    expect(turns).toBe(2);
    expect(told).toEqual([first.heading, later.heading]);
  });

  it('leaves the angle where a drag put it while the construction goes on', () => {
    const { first, later, counted } = painted({ taken: true, drag: 1, tilt: -0.4 });
    expect(later).toMatchObject({ heading: first.heading, pitch: first.pitch });
    expect(counted.at(-1)).toBeGreaterThan(counted.at(0) ?? 0);
  });
});

describe('city tour', () => {
  const STOP_MS = 5000;
  const STOPS = 26;

  it.each([
    ['1280x800', stageOf(1280, 750, false, 460), false],
    ['1512x799', stageOf(1512, 750, false, 460), false],
    ['390x844', stageOf(390, 680, true, 340), true],
    ['1728x857', stageOf(1728, 800, false, 500), false],
  ])('shows only buildings that stay in the picture at %s', (_size, view, narrow) => {
    const year = layout(pulls(600, 1), narrow);
    const seen: boolean[] = [];
    let visited: Building | null = null;
    let at: Camera | null = null;
    const play: Play = {
      clock: 0,
      held: 0,
      previous: 0,
      step: -1,
      on: true,
      seen: true,
      begun: true,
    };
    const paint = framePainter({
      canvas: { style: {} } as HTMLCanvasElement,
      city: year,
      stage: view,
      gpu: {
        live: () => true,
        coarsen: () => undefined,
        build: async () => undefined,
        stop: () => undefined,
        draw: () => undefined,
      },
      pick: () => null,
      showCard: (building, _alpha, cam) => {
        visited = building;
        at = cam;
      },
      input: {
        x: -1,
        y: -1,
        drag: 0,
        tilt: 0,
        taken: false,
        down: false,
        moved: 0,
        hot: null,
        was: null,
        aim: () => null,
      },
      play,
      count: () => undefined,
    });
    const firstStop = 3500;
    for (let clock = 0; clock < firstStop + STOPS * STOP_MS; clock += 250) {
      play.clock = clock;
      paint();
      if (clock < firstStop || !visited || !at) continue;
      const { x, y } = anchorOf(view.lens, at, visited);
      seen.push(x >= 0 && x <= view.width && y >= 0 && y <= view.floor);
    }
    expect(seen.length).toBeGreaterThan(STOPS);
    expect(seen.filter((inside) => !inside)).toHaveLength(0);
  });

  it('leaves a stop that a camera move took out of the picture', () => {
    let zoom = 1;
    let shown: Building | null = null;
    let at: Camera | null = null;
    const year = layout(pulls(600, 1), false);
    const play: Play = {
      clock: 0,
      held: 0,
      previous: 0,
      step: -1,
      on: true,
      seen: true,
      begun: true,
    };
    const paint = framePainter({
      canvas: { style: {} } as HTMLCanvasElement,
      city: year,
      stage,
      gpu: {
        live: () => true,
        coarsen: () => undefined,
        build: async () => undefined,
        stop: () => undefined,
        draw: () => undefined,
      },
      pick: () => null,
      showCard: (building, _alpha, cam) => {
        shown = building;
        at = cam;
      },
      input: {
        x: -1,
        y: -1,
        drag: 0,
        tilt: 0,
        taken: false,
        down: false,
        moved: 0,
        hot: null,
        was: null,
        aim: () => null,
      },
      play,
      count: () => undefined,
      pilot: {
        steer: (cam) => {
          cam.zoom = zoom;
        },
      },
    });
    const paintAt = (clock: number) => {
      play.clock = clock;
      paint();
      if (!(shown && at)) throw new Error('no stop is shown');
      const building: Building = shown;
      const { x } = anchorOf(stage.lens, at, building);
      return { building, inside: x > 0 && x < stage.width };
    };
    for (let clock = 0; clock < 4000; clock += 250) {
      play.clock = clock;
      paint();
    }
    const before = paintAt(4000);
    zoom = 0.4;
    const after = paintAt(4100);
    expect(after.building).not.toBe(before.building);
    expect(after.inside).toBe(true);
  });
});

describe('city tour across repositories', () => {
  const year = layout(readCity(published as unknown as CityFile).pulls, false);
  const view = stageOf(1280, 750, false, 460);
  const repos = new Set(year.done.map(({ pull }) => pull.repo));

  const stops = (count: number) => {
    const seen: Building[] = [];
    const play: Play = {
      clock: 0,
      held: 0,
      previous: 0,
      step: -1,
      on: true,
      seen: true,
      begun: true,
    };
    const paint = framePainter({
      canvas: { style: {} } as HTMLCanvasElement,
      city: year,
      stage: view,
      gpu: {
        live: () => true,
        coarsen: () => undefined,
        build: async () => undefined,
        stop: () => undefined,
        draw: () => undefined,
      },
      pick: () => null,
      showCard: (building) => {
        if (building && seen.at(-1) !== building) seen.push(building);
      },
      input: {
        x: -1,
        y: -1,
        drag: 0,
        tilt: 0,
        taken: false,
        down: false,
        moved: 0,
        hot: null,
        was: null,
        aim: () => null,
      },
      play,
      count: () => undefined,
    });
    for (let clock = 0; seen.length < count && clock < count * 20_000; clock += 250) {
      play.clock = clock;
      paint();
    }
    return seen;
  };

  it('starts at the crane, then visits every repository before any of them again', () => {
    const [crane, ...merged] = stops(1 + repos.size);
    expect(crane?.pull.open).toBe(true);
    expect(merged[0]?.pull.repo).not.toBe(crane?.pull.repo);
    const others = new Set(merged.slice(0, repos.size - 1).map(({ pull }) => pull.repo));
    expect(others.size).toBe(repos.size - 1);
  });

  it('never stops twice in a row in one repository', () => {
    const names = stops(20).map(({ pull }) => pull.repo);
    expect(names.filter((name, at) => name === names[at - 1])).toEqual([]);
  });

  it('starts the merged stops at one of the tallest buildings', () => {
    const [, first] = stops(2);
    const floors = year.done.map((building) => building.floors).sort((a, b) => a - b);
    expect(first?.floors).toBeGreaterThanOrEqual(floors[Math.floor(floors.length * 0.9)] ?? 42);
  });
});

describe('city camera on a building chosen with the keyboard', () => {
  const data = readCity(published as unknown as CityFile).pulls;

  const chooser = (width: number, height: number, narrow: boolean, floor: number, on: boolean) => {
    const year = layout(data, narrow);
    const view = stageOf(width, height, narrow, floor);
    const play: Play = {
      clock: 5000,
      held: 0,
      previous: 5,
      step: -1,
      on,
      seen: true,
      begun: true,
    };
    let at: Camera | null = null;
    const canvas = {
      style: {},
      parentElement: null,
      addEventListener: () => undefined,
    } as unknown as HTMLCanvasElement;
    const nav = navigator(
      {
        moved: () => undefined,
        moving: () => undefined,
        picked: () => undefined,
        framed: () => undefined,
        ready: () => undefined,
      },
      () => !on,
    );
    const { input, pilot } = nav.drive({
      canvas,
      city: year,
      view: { lens: view.lens } as View,
      play,
      repaint: () => undefined,
      signal: new AbortController().signal,
    });
    vi.spyOn(performance, 'now').mockImplementation(() => play.clock);
    const paint = framePainter({
      canvas,
      city: year,
      stage: view,
      gpu: {
        live: () => true,
        coarsen: () => undefined,
        build: async () => undefined,
        stop: () => undefined,
        draw: ({ cam }: Shot) => {
          at = { ...cam };
        },
      },
      pick: () => null,
      showCard: () => undefined,
      input,
      play,
      count: () => undefined,
      pilot,
    });
    paint();
    const inside = (building: Building) => {
      if (!at) return false;
      const { x, y } = anchorOf(view.lens, at, building);
      return x >= 0 && x <= width && y >= 0 && y <= floor;
    };
    const choose = (building: Building, frames: number) => {
      play.step = year.all.indexOf(building);
      pilot?.seek?.(building, view);
      for (let frame = 0; frame < frames; frame++) {
        if (on) play.clock += 33;
        paint();
      }
      return inside(building);
    };
    const away = () => {
      const found = year.all.find((building) => !inside(building));
      if (!found) throw new Error('every building is already in the picture');
      return found;
    };
    return { year, choose, away };
  };

  const biggest = (year: City) => {
    const found = year.all.find(({ pull }) => pull.repo === 'portfolio' && pull.number === 562);
    if (!found) throw new Error('portfolio#562 is not in the published city');
    return found;
  };

  it('jumps to portfolio#562 at 1728x857 with motion off', () => {
    const { year, choose } = chooser(1728, 800, false, 500, false);
    expect(choose(biggest(year), 1)).toBe(true);
  });

  it('flies to a building outside the picture over several frames and stays on it', () => {
    const { choose, away } = chooser(1728, 800, false, 500, true);
    const hidden = away();
    expect(choose(hidden, 1)).toBe(false);
    expect(choose(hidden, 90)).toBe(true);
    expect(choose(hidden, 600)).toBe(true);
  });

  it.each([
    ['1728x857', 1728, 800, false, 500],
    ['1280x800', 1280, 750, false, 460],
    ['390x844', 390, 680, true, 340],
  ])('can bring every building into the picture at %s', (_size, width, height, narrow, floor) => {
    const { year, choose } = chooser(width, height, narrow, floor, false);
    const outside = year.all.filter((building) => !choose(building, 1));
    expect(outside.map(({ pull }) => `${pull.repo}#${pull.number}`)).toEqual([]);
  });
});
