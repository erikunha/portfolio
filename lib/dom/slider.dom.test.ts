import { describe, expect, it } from 'vitest';

const load = () => import('./slider');
const RANGE = { value: 50, min: 0, max: 100, step: 2 };

function track(left: number, width: number): Element {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => new DOMRect(left, 0, width, 10);
  return element;
}

describe('sliderValueForKey', () => {
  it.each([
    ['ArrowRight', 52],
    ['ArrowUp', 52],
    ['ArrowLeft', 48],
    ['ArrowDown', 48],
    ['PageUp', 60],
    ['PageDown', 40],
    ['Home', 0],
    ['End', 100],
    ['Tab', null],
  ])('moves %s to %s', async (key, expected) => {
    const { sliderValueForKey } = await load();
    expect(sliderValueForKey(key, RANGE)).toBe(expected);
  });

  it.each([
    ['PageUp', 100],
    ['PageDown', 0],
  ])('stops %s at the end of the range', async (key, expected) => {
    const { sliderValueForKey } = await load();
    expect(sliderValueForKey(key, { ...RANGE, value: expected })).toBe(expected);
  });
});

describe('percentAlong', () => {
  it.each([
    [200, 0],
    [250, 25],
    [400, 100],
    [100, 0],
    [900, 100],
  ])('reads a pointer at x %d as %d percent of a track from 200 to 400', async (x, expected) => {
    const { percentAlong } = await load();
    expect(percentAlong(track(200, 200), x)).toBe(expected);
  });

  it('has no reading without a track or with one that has no width', async () => {
    const { percentAlong } = await load();
    expect(percentAlong(null, 250)).toBeNull();
    expect(percentAlong(track(200, 0), 250)).toBeNull();
  });
});
