import { describe, expect, it } from 'vitest';
import { METER_FLOOR_SEGMENTS, nextFilledCount, pickMeterTarget } from './meter-walk';

const CEILING = 11;
const ALMOST_ONE = 0.999;

describe('the meter walk', () => {
  it('picks a target between the floor and the channel level', () => {
    expect(pickMeterTarget(CEILING, 0)).toBe(METER_FLOOR_SEGMENTS);
    expect(pickMeterTarget(CEILING, 0.5)).toBe(7);
    expect(pickMeterTarget(CEILING, ALMOST_ONE)).toBe(CEILING);
  });

  it('never fills past a channel level that is below the floor', () => {
    expect(pickMeterTarget(1, ALMOST_ONE)).toBe(1);
    expect(pickMeterTarget(0, ALMOST_ONE)).toBe(0);
  });

  it('moves one square at a time, up, down or not at all', () => {
    expect(nextFilledCount(5, 9)).toBe(6);
    expect(nextFilledCount(5, 2)).toBe(4);
    expect(nextFilledCount(5, 5)).toBe(5);
  });
});
