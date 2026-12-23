import { describe, expect, it } from 'vitest';
import { wilsonInterval } from '@/evals/ask/interval';

describe('wilsonInterval', () => {
  it('puts the 95 percent interval of 94 out of 98 at about 0.90 to 0.98', () => {
    const { low, high } = wilsonInterval(94, 98);
    expect(low).toBeCloseTo(0.8997, 3);
    expect(high).toBeCloseTo(0.984, 3);
  });

  it('stays inside 0 and 1 at both ends, with a width a perfect score does not hide', () => {
    expect(wilsonInterval(10, 10).high).toBe(1);
    expect(wilsonInterval(10, 10).low).toBeCloseTo(0.7225, 3);
    expect(wilsonInterval(0, 10).low).toBe(0);
    expect(wilsonInterval(0, 10).high).toBeCloseTo(0.2775, 3);
  });

  it('says nothing is known when nothing was measured', () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });
});
