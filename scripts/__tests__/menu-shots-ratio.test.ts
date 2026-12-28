import { beforeEach, describe, expect, it } from 'vitest';
import { SHOT_MARGIN, SHOT_OUTPUT_WIDTH } from '@/content/section-shot';
import {
  completeEnd,
  photographWhenAvailable,
  pickEncoding,
  shotRatio,
} from '@/scripts/menu-shots/capture';

const SIDE_LIMIT = 16_383;
const SECTION_WIDTH = 288;

describe('the scale a section is drawn at', () => {
  it('fills the output width', () => {
    expect(shotRatio('phone', SECTION_WIDTH, 900) * (SECTION_WIDTH + 2 * SHOT_MARGIN)).toBeCloseTo(
      SHOT_OUTPUT_WIDTH.phone,
    );
  });

  it('is lowered so a very tall section still fits the picture format', () => {
    const height = 9_000;
    expect(
      shotRatio('phone', SECTION_WIDTH, height) * (height + 2 * SHOT_MARGIN),
    ).toBeLessThanOrEqual(SIDE_LIMIT);
  });
});

const KB = 1024;
const bytes = (size: number) => Buffer.alloc(size * KB);

describe('which encoding of a picture is published', () => {
  it.each([
    { lossless: 100, avif: 90, picked: 100 },
    { lossless: 200, avif: 90, picked: 90 },
    { lossless: 240, avif: 225, picked: 225 },
  ])('takes $picked KB of $lossless lossless and $avif AVIF', ({ lossless, avif, picked }) => {
    expect(pickEncoding(bytes(lossless), bytes(avif))).toHaveLength(picked * KB);
  });

  it('takes neither when both are over the limit', () => {
    expect(pickEncoding(bytes(300), bytes(240))).toBeUndefined();
  });
});

describe('a picture narrowed to stay within the longest side', () => {
  it('is a whole number of pixels across, so its height follows its width', () => {
    const across = 358 + 2 * SHOT_MARGIN;
    const width = shotRatio('phone', 358, 6150) * across;

    expect(width).toBeLessThan(SHOT_OUTPUT_WIDTH.phone);
    expect(width).toBeCloseTo(Math.round(width), 6);
  });
});

describe('where a section longer than the limit ends', () => {
  const row = (top: number) => ({ top, bottom: top + 20 });
  const rows = [row(0), row(30), row(60)];

  it('ends on the last complete row inside the limit', () => {
    expect(completeEnd(70, rows, rows)).toBe(50);
  });

  it('never ends through a line that stands beside a shorter block', () => {
    expect(completeEnd(70, rows, [...rows, { top: 45, bottom: 58 }])).toBe(20);
  });
});

describe('a section that says its data is unavailable', () => {
  const unavailableFor = (reads: number) => {
    let seen = 0;
    return () => Promise.resolve(++seen <= reads);
  };
  const subject = (reads: number) => {
    const loads = { count: 0 };
    const retry = () => {
      loads.count += 1;
      return Promise.resolve();
    };
    return { loads, unavailable: unavailableFor(reads), retry };
  };
  const taken: string[] = [];
  const photograph = () => {
    taken.push('picture');
    return Promise.resolve('picture');
  };

  beforeEach(() => {
    taken.length = 0;
  });

  it('is loaded again until it has its data, then photographed once', async () => {
    const section = subject(2);
    const budget = { retries: 3 };

    expect(await photographWhenAvailable(section, budget, photograph)).toBe('picture');
    expect(section.loads.count).toBe(2);
    expect(budget.retries).toBe(1);
    expect(taken).toHaveLength(1);
  });

  it('is left out, never photographed, once the retries of the run are spent', async () => {
    const budget = { retries: 1 };

    expect(await photographWhenAvailable(subject(5), budget, photograph)).toBeUndefined();
    expect(await photographWhenAvailable(subject(1), budget, photograph)).toBeUndefined();
    expect(taken).toEqual([]);
  });
});
