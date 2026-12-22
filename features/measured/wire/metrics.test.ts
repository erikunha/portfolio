import { describe, expect, it } from 'vitest';

describe('rateVital', () => {
  it('counts a value on a threshold in the better rating, for each vital', async () => {
    const { rateVital } = await import('@/features/measured/wire/metrics');
    const edges = [
      ['LCP', 2500, 2501, 4000, 4001],
      ['INP', 200, 201, 500, 501],
      ['CLS', 0.1, 0.1001, 0.25, 0.2501],
    ] as const;

    for (const [name, lastGood, firstFair, lastFair, firstPoor] of edges) {
      expect(
        [lastGood, firstFair, lastFair, firstPoor].map((value) => rateVital(name, value)),
        name,
      ).toEqual(['good', 'needs-improvement', 'needs-improvement', 'poor']);
    }
  });
});
