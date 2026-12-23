export type Interval = { low: number; high: number };

const Z_95 = 1.959964;
const BOUND_DECIMALS = 4;

const bound = (value: number): number =>
  Number(Math.min(1, Math.max(0, value)).toFixed(BOUND_DECIMALS));

export function wilsonInterval(passed: number, total: number): Interval {
  if (total === 0) return { low: 0, high: 1 };
  const rate = passed / total;
  const zSquared = Z_95 ** 2;
  const scale = 1 + zSquared / total;
  const centre = (rate + zSquared / (2 * total)) / scale;
  const spread = rate * (1 - rate) + zSquared / (2 * total) / 2;
  const half = (Z_95 * Math.sqrt(spread / total)) / scale;
  return { low: bound(centre - half), high: bound(centre + half) };
}
