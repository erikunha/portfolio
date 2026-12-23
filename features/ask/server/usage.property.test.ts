import { test } from '@fast-check/vitest';
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { askBudgetCost } from '@/features/ask/server/usage';

const tokens = fc.nat(100_000);
const usage = fc.record({
  plainInput: tokens,
  cacheReadTokens: tokens,
  cacheWriteTokens: tokens,
  outputTokens: tokens,
});

const cost = ({
  plainInput,
  ...counts
}: {
  plainInput: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}) =>
  askBudgetCost({
    ...counts,
    billedInputTokens: plainInput + counts.cacheReadTokens + counts.cacheWriteTokens,
  });

test.prop([usage, fc.integer({ min: 1, max: 100_000 })])(
  'cost increases when tokens are added to any billing class',
  (counts, added) => {
    const original = cost(counts);
    expect(Number.isSafeInteger(original)).toBe(true);
    expect(original).toBeGreaterThanOrEqual(0);
    expect(cost({ ...counts, plainInput: counts.plainInput + added })).toBeGreaterThan(original);
    expect(cost({ ...counts, cacheReadTokens: counts.cacheReadTokens + added })).toBeGreaterThan(
      original,
    );
    expect(cost({ ...counts, cacheWriteTokens: counts.cacheWriteTokens + added })).toBeGreaterThan(
      original,
    );
    expect(cost({ ...counts, outputTokens: counts.outputTokens + added })).toBeGreaterThan(
      original,
    );
  },
);

it.each([
  [{ plainInput: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }, 1],
] as const)('charges the first output token', (counts, added) => {
  expect(cost({ ...counts, outputTokens: added })).toBeGreaterThan(cost(counts));
});
