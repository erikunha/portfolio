import { beforeEach, describe, expect, it } from 'vitest';
import { SHOT_MARGIN, SHOT_OUTPUT_WIDTH } from '@/content/section-shot';
import {
  chooseEncoding,
  completeEnd,
  photographWhenAvailable,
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
const DRAFT_EXCESS = 1.09;
const kilobytes = (size: number) => Buffer.alloc(Math.round(size * KB));

function encoderOf(finals: Record<number, number>) {
  const calls: { quality: number; effort: number }[] = [];
  const efforts = new Set<number>();
  const avifAt = (options: { quality: number; effort: number }) => {
    calls.push(options);
    efforts.add(options.effort);
    const size = finals[options.quality] ?? 1;
    const isDraft = options.effort === Math.min(...efforts);
    return Promise.resolve(kilobytes(isDraft ? size * DRAFT_EXCESS : size));
  };
  const finalQualities = () =>
    calls.filter(({ effort }) => effort > Math.min(...efforts)).map(({ quality }) => quality);
  return { avifAt, finalQualities };
}

describe('which encoding of a picture is published', () => {
  it('is the lossless one when it is hardly heavier, with no slow encode at all', async () => {
    const { avifAt, finalQualities } = encoderOf({ 65: 90 });

    const chosen = await chooseEncoding(kilobytes(100), avifAt);

    expect(chosen).toMatchObject({ quality: 'lossless' });
    expect(chosen?.bytes).toHaveLength(100 * KB);
    expect(finalQualities()).toEqual([]);
  });

  it.each([
    {
      name: 'the best AVIF when lossless is much heavier',
      lossless: 200,
      sizes: { 65: 90 },
      quality: 65,
    },
    {
      name: 'the best AVIF when lossless is over the limit',
      lossless: 300,
      sizes: { 65: 270 },
      quality: 65,
    },
    {
      name: 'the next quality when the best is too heavy',
      lossless: 600,
      sizes: { 65: 330, 55: 270 },
      quality: 55,
    },
    {
      name: 'the lowest quality for a very heavy section',
      lossless: 600,
      sizes: { 65: 500, 55: 400, 45: 310, 40: 260 },
      quality: 40,
    },
  ])('is $name, encoded slowly once', async ({ lossless, sizes, quality }) => {
    const { avifAt, finalQualities } = encoderOf(sizes);

    expect(await chooseEncoding(kilobytes(lossless), avifAt)).toMatchObject({ quality });
    expect(finalQualities()).toEqual([quality]);
  });

  it('is the next quality when the final file comes out heavier than its draft promised', async () => {
    const sizes: Record<number, number[]> = { 65: [300, 295], 55: [200, 180] };
    const chosen = await chooseEncoding(undefined, ({ quality }) =>
      Promise.resolve(kilobytes(sizes[quality]?.shift() ?? 1)),
    );

    expect(chosen).toMatchObject({ quality: 55 });
  });

  it('stays when the draft is over the limit and the final file fits', async () => {
    const sizes: Record<number, number[]> = { 65: [400, 360], 55: [320, 285] };
    const chosen = await chooseEncoding(undefined, ({ quality }) =>
      Promise.resolve(kilobytes(sizes[quality]?.shift() ?? 1)),
    );

    expect(chosen).toMatchObject({ quality: 55 });
  });

  it('is none when every quality is over the limit', async () => {
    const { avifAt } = encoderOf({ 65: 500, 55: 450, 45: 400, 40: 350 });

    expect(await chooseEncoding(kilobytes(600), avifAt)).toBeUndefined();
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
