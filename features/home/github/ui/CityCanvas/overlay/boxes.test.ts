import { describe, expect, it } from 'vitest';
import { shadesOf } from './boxes';

const head = { left: -0.125, top: 1.1, right: 3.25, bottom: 4.5 };
const tag = { box: { left: 5, top: 6, right: 7, bottom: 8 } };

describe('overlay shades', () => {
  it('keeps exact edge values in order and truncates excess boxes at capacity', () => {
    const shade = shadesOf(2);
    expect(shade([head], [tag, tag])).toEqual([-0.125, 1.1, 3.25, 4.5, 5, 6, 7, 8]);
  });

  it('reuses the array and clears every unused edge as boxes disappear', () => {
    const shade = shadesOf(3);
    const full = shade([head], [tag, tag]);
    const fewer = shade([head], []);
    expect(fewer).toBe(full);
    expect(fewer).toEqual([-0.125, 1.1, 3.25, 4.5, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(shade([], [])).toEqual(new Array(12).fill(0));
  });

  it('keeps independent shade arrays across interleaved frames', () => {
    const first = shadesOf(1);
    const second = shadesOf(1);
    const saved = first([head], []);
    expect(second([], [tag])).toEqual([5, 6, 7, 8]);
    expect(saved).toEqual([-0.125, 1.1, 3.25, 4.5]);
  });
});
