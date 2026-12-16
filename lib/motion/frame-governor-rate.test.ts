import { beforeEach, describe, expect, it } from 'vitest';
import {
  FRAME_GOVERNOR_RATE_DIVISORS,
  getFrameGovernorTickMultiplier,
  setFrameGovernorLevel,
} from './frame-governor-rate';

const UNKNOWN_LEVEL = 99;
const NEGATIVE_LEVEL = -1;
const NO_LEVEL = 0;
const DEFAULT_MULTIPLIER = 1;

describe('frame governor rate', () => {
  beforeEach(() => setFrameGovernorLevel(NO_LEVEL));

  it('starts at the base rate', () => {
    expect(getFrameGovernorTickMultiplier()).toBe(DEFAULT_MULTIPLIER);
  });

  it('maps every level to its divisor', () => {
    FRAME_GOVERNOR_RATE_DIVISORS.forEach((divisor, level) => {
      setFrameGovernorLevel(level);
      expect(getFrameGovernorTickMultiplier()).toBe(divisor);
    });
  });

  it('doubles the divisor at each level', () => {
    expect(FRAME_GOVERNOR_RATE_DIVISORS).toEqual([1, 2, 4, 8, 16, 32]);
  });

  it('falls back to the base rate for a level outside the table', () => {
    setFrameGovernorLevel(UNKNOWN_LEVEL);
    expect(getFrameGovernorTickMultiplier()).toBe(DEFAULT_MULTIPLIER);
    setFrameGovernorLevel(NEGATIVE_LEVEL);
    expect(getFrameGovernorTickMultiplier()).toBe(DEFAULT_MULTIPLIER);
  });
});
