import { describe, expect, it } from 'vitest';
import type { CityPull } from '@/features/home/github/model/city-snapshot';
import { pulls } from '@/tests/support/city-pulls';
import { layout, PLAZA_SHIFT } from './layout';

const LINES_PER_FILE = 20;
const SCALE_AREA = { wide: 433_000, narrow: 250_300 } as const;
const BACK = { wide: 1.42, narrow: 1.12 } as const;
const WIDEST_SPAN = { wide: 4.77, narrow: 5.93 } as const;
const TURN = Math.PI * 2;
const PLACES = 6;

type Cell = readonly [x: number, z: number, radius: number, angle: number];
type Point = readonly [x: number, z: number];
type Screen = keyof typeof BACK;
type Counts = readonly [lead: number, ...villages: number[]];

const clampTo = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function scaleOf(all: readonly CityPull[], screen: Screen): number {
  const area = all.reduce((total, { size, files }) => {
    const width = 12 + 1.25 * Math.log2(1 + size + files * LINES_PER_FILE);
    return total + (clampTo(width, 14, 31) + 4) ** 2;
  }, 0);
  return clampTo(Math.sqrt(SCALE_AREA[screen] / Math.max(1, area)), 0.8, 1.4);
}

function everyCell(count: number, scale: number, margin: number): Cell[] {
  const half = Math.ceil(Math.sqrt(count)) + margin;
  const spacing = 37 * scale;
  const street = (spacing / 37) * 10;
  const lines = Array.from({ length: half * 2 + 1 }, (_, at) => {
    const index = at - half;
    return index * spacing + Math.round(index / 6) * street;
  });
  return lines
    .flatMap((x) => lines.map((z): Cell => [x, z, Math.hypot(x, z), Math.atan2(z, x)]))
    .sort((a, b) => a[2] - b[2]);
}

function isFree([x, z, radius]: Cell, taken: readonly Point[], scale: number): boolean {
  const gap = (from: number, to: number) => Math.max(0, Math.abs(from - to) - 31 * scale);
  return (
    radius >= 120 * scale &&
    taken.every(([atX, atZ]) => Math.hypot(gap(atX, x), gap(atZ, z)) >= 96 * scale * 1.45)
  );
}

type Ask = { count: number; total: number; scale: number; screen: Screen; taken: readonly Point[] };

function closestFree({ count, total, scale, screen, taken }: Ask): Point[] {
  const widest = taken.length ? WIDEST_SPAN[screen] : TURN;
  const span = Math.min(widest, (count * 37 * scale) / (120 * scale));
  const start = BACK[screen] + span / 2;
  const clear = (radius: number, angle: number) =>
    radius * Math.sin(Math.min(Math.PI / 2, angle)) >= 18 * scale;
  const fits = (cell: Cell) => {
    const at = (((start - cell[3]) % TURN) + TURN) % TURN;
    if (at > span || !clear(cell[2], at) || !clear(cell[2], span - at)) return false;
    return isFree(cell, taken, scale);
  };
  for (let margin = 22; ; margin *= 2) {
    const found = everyCell(total, scale, margin).filter(fits);
    if (found.length >= count) return found.slice(0, count).map(([x, z]) => [x, z]);
  }
}

const rounded = (points: readonly Point[]) =>
  points.map(([x, z]) => `${x.toFixed(PLACES)}:${z.toFixed(PLACES)}`);

function shape(points: readonly Point[]): string[] {
  const inOrder = [...points].sort(([x, z], [toX, toZ]) =>
    Math.abs(x - toX) > 1 ? x - toX : z - toZ,
  );
  const [first = [0, 0]] = inOrder;
  return rounded(inOrder.map(([x, z]) => [x - first[0], z - first[1]]));
}

function cityOf(counts: Counts, salt: number): CityPull[] {
  const [template] = pulls(1);
  if (!template) throw new Error('no pull request to copy');
  return counts
    .flatMap((count, repo) => Array.from({ length: count }, (_, index) => ({ repo, index })))
    .map(({ repo, index }, number) => ({
      ...template,
      repo: `repo-${repo + 10}`,
      number,
      open: false,
      size: (index * 137 + salt * 911) % 4000,
      files: (index * 7 + salt) % 40,
      day: `2026-05-${String(1 + (index % 28)).padStart(2, '0')}`,
    }));
}

const CASES: readonly Counts[] = [
  [1],
  [2],
  [9],
  [60],
  [300],
  [900],
  [8, 4],
  [40, 12, 7],
  [120, 30, 25, 9, 4],
  [300, 90, 41, 16, 5, 4],
  [30, 29],
  [200, 199, 5],
  [50, 49, 48, 47, 46, 45, 44, 43],
];

describe('seats in the city', () => {
  it.each(['wide', 'narrow'] as const)('are the closest free grid cells, %s', (screen) => {
    for (const [salt, counts] of CASES.entries()) {
      const all = cityOf(counts, salt);
      const scale = scaleOf(all, screen);
      const { done } = layout(all, screen === 'narrow');
      const seatsOf = (repo: string) =>
        [...done]
          .reverse()
          .filter(({ pull }) => pull.repo === repo)
          .map(({ x, z }): Point => [x, z - PLAZA_SHIFT[screen]]);
      const [lead = 0, ...villages] = counts;
      const taken = villages.flatMap((_, at) => seatsOf(`repo-${at + 11}`));
      const expected = closestFree({ count: lead, total: all.length, scale, screen, taken });
      expect(rounded(seatsOf('repo-10')), `${counts}`).toEqual(rounded(expected));
      for (const [at, count] of villages.entries()) {
        const lot = everyCell(count, scale, 22).slice(0, count);
        expect(shape(seatsOf(`repo-${at + 11}`)), `${counts}`).toEqual(
          shape(lot.map(([x, z]) => [x, z])),
        );
      }
    }
  });
});
