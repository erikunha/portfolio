import { describe, expect, it } from 'vitest';
import { SHOT_MARGIN, SHOT_OUTPUT_WIDTH } from '@/content/section-shot';
import { pickEncoding, shotRatio } from '@/scripts/menu-shots/capture';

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
