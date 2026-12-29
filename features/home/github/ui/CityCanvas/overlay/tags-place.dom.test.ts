import { describe, expect, it, vi } from 'vitest';
import { camera, type Lens, project } from '@/features/home/github/engine/camera';
import type { Flown } from '@/features/home/github/engine/city';
import { type Box, covers } from './boxes';
import { placeTags, type Space, type Tag } from './tags';

const GAP = 4;
const MARGIN = 8;
const CELL = 8;
const CASES = 1500;
const DEPTH = 1000;
const LENS: Lens = { focal: 1, distance: DEPTH, targetY: 0, centreX: 0, centreY: 0 };

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Wanted = Size & { raw: Point; spot: Point };
type Field = Space['field'];
type Case = { across: number; field: Field; tags: Wanted[]; taken: Box[]; kept: Box[] };
type Random = (low: number, high: number) => number;

function randomFrom(start: number): Random {
  let seed = start;
  return (low, high) => {
    seed = (seed * 48271) % 2147483647;
    return low + (seed % (high - low + 1));
  };
}

const boxAt = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function wantedOf(random: Random, across: number, field: Field): Wanted {
  const width = random(0, 9) ? random(20, 130) : random(0, Math.ceil(across));
  const height = random(10, 40);
  const x = random(0, 3)
    ? random(-80, Math.ceil(across) + 80)
    : MARGIN + CELL * random(0, 30) + width / 2 + CELL / 2;
  const y = random(Math.floor(field.top) - 60, Math.ceil(field.bottom) + 60) + random(0, 3) / 4;
  const raw = { x: 0, y: 0 };
  project(LENS, camera(), [x * DEPTH, -y * DEPTH, 0], raw);
  const spot = { x: clamp(raw.x, 0, across), y: clamp(raw.y, field.top, field.bottom) };
  return { width, height, raw, spot };
}

const aroundSeats = ({ raw, width, height }: Wanted): Box => {
  const half = (width + GAP) * 0.75;
  const tall = (height + GAP) * 1.5;
  return boxAt(raw.x - half, raw.y - height - tall, half * 2, height + tall * 2);
};

function scattered(random: Random, across: number, most: number): Box[] {
  return Array.from({ length: random(0, most) }, () => {
    const left = random(0, 1) ? MARGIN + CELL * random(0, 40) + GAP : random(-20, across) + 0.5;
    const top = random(0, 1) ? CELL * random(0, 40) - GAP : random(-20, 400) + 0.25;
    return boxAt(left, top, random(1, 200), random(1, 80));
  });
}

function caseOf(seed: number): Case {
  const random = randomFrom(seed * 7919 + 1);
  const across = random(60, 500) + random(0, 1) * 0.5;
  const top = random(0, 40) + random(0, 3) / 4;
  const field = { top, bottom: top + random(20, 300) };
  const tags = Array.from({ length: random(1, 3) }, () => wantedOf(random, across, field));
  const taken = [...tags.map(aroundSeats), ...scattered(random, Math.floor(across), 9)];
  return { across, field, tags, taken, kept: scattered(random, Math.floor(across), 3) };
}

const isFree = (box: Box, busy: readonly Box[]) => !busy.some((other) => covers(box, other, GAP));

function everyPlace({ across, field }: Case, { width, height }: Wanted): Box[] {
  const found: Box[] = [];
  for (let top = field.top; top + height <= field.bottom; top += CELL) {
    for (let left = MARGIN; left + width <= across - MARGIN; left += CELL) {
      found.push(boxAt(left, top, width, height));
    }
  }
  return found;
}

function search(one: Case, tag: Wanted, busy: readonly Box[], packed: boolean): Box | null {
  const free = everyPlace(one, tag).filter((box) => isFree(box, busy));
  const away = (box: Box) =>
    Math.hypot(box.left + tag.width / 2 - tag.spot.x, box.bottom - tag.spot.y);
  if (!packed) free.sort((a, b) => away(a) - away(b));
  return free[0] ?? null;
}

function arranged(one: Case, packed: boolean) {
  const placed: Box[] = [];
  const boxes = one.tags.map((tag) => {
    const busy = [...one.taken, ...placed];
    const box = search(one, tag, [...busy, ...one.kept], packed) ?? search(one, tag, busy, packed);
    if (box) placed.push(box);
    return box;
  });
  const missed = boxes.filter((box) => !(box && isFree(box, one.kept))).length;
  return { boxes, missed };
}

function expectedOf(one: Case) {
  const loose = arranged(one, false);
  if (!loose.missed) return { boxes: loose.boxes, packed: false };
  const tight = arranged(one, true);
  const packed = tight.missed < loose.missed;
  return { boxes: packed ? tight.boxes : loose.boxes, packed };
}

function tagFrom({ width, height, raw }: Wanted): Tag {
  const element = document.createElement('button');
  Object.defineProperties(element, {
    offsetWidth: { value: width },
    offsetHeight: { value: height },
  });
  const spots: Tag['spots'] = [[raw.x * DEPTH, -raw.y * DEPTH, 0]];
  return { element, level: 'month', rank: 'first', spots, reseat: vi.fn(), buildings: [] };
}

function placedBy({ across, field, tags, taken, kept }: Case): (Box | null)[] {
  const made = tags.map(tagFrom);
  const view = { lens: LENS, width: across, height: field.bottom + MARGIN };
  const space = { taken, card: [], kept, field, most: tags.length, months: 0 };
  const scene = { view } as unknown as Flown;
  const seats = placeTags(made, scene, camera(), { ...space, roam: false, stay: true });
  return made.map((tag) => seats.find((seat) => seat.tag === tag)?.box ?? null);
}

describe('names with no seat beside their place', () => {
  it('take the free cell of the grid that a plain search of every cell takes', () => {
    const seen = { found: 0, none: 0, packed: 0 };
    for (let seed = 0; seed < CASES; seed++) {
      const one = caseOf(seed);
      const { boxes, packed } = expectedOf(one);
      expect(placedBy(one), `case ${seed}`).toEqual(boxes);
      for (const box of boxes) seen[box ? 'found' : 'none']++;
      if (packed) seen.packed++;
    }
    expect(Math.min(seen.found, seen.none, seen.packed)).toBeGreaterThan(0);
  });

  it('take the left one of two cells that are equally close', () => {
    const raw = { x: 40, y: -100 };
    const tag: Wanted = { width: 24, height: 20, raw, spot: { x: 40, y: 0 } };
    const one = { across: 100, field: { top: 0, bottom: 20 }, tags: [tag], taken: [], kept: [] };
    expect(placedBy(one)).toEqual([boxAt(24, 0, 24, 20)]);
  });
});
