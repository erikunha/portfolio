import { test } from '@fast-check/vitest';
import fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { reserveBudget, setBudgetStore, settleBudget } from '@/features/ask/server/budget';
import {
  ASK_RESERVED_INPUT_TOKENS,
  askReservationCost,
} from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';
import { FakeRedis } from '@/tests/support/fake-redis';

const outputBudget = fc.nat(ASK_MAX_OUTPUT_TOKENS);
const inputTokens = fc.nat(ASK_RESERVED_INPUT_TOKENS);
const overrunTokens = fc.integer({ min: 1, max: ASK_RESERVED_INPUT_TOKENS });

async function checkSettlement(
  maxOutput: number,
  plainInput: number,
  cacheRead: number,
  output: number,
  overrun: number,
) {
  const redis = new FakeRedis();
  const capacity = askReservationCost(ASK_MAX_OUTPUT_TOKENS) * 100;
  setBudgetStore({
    capacity,
    dailyCapacity: capacity,
    reserve: (key, amount) => redis.incrby(key, amount),
    async release(key, amount) {
      await redis.decrby(key, amount);
    },
    async chargeOverage(key, amount) {
      await redis.incrby(key, amount);
    },
  });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-15T10:30:00Z'));
  try {
    let spent = 0;
    for (const usage of [
      {
        billedInputTokens: plainInput + cacheRead,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: 0,
        outputTokens: Math.min(output, maxOutput),
      },
      {
        billedInputTokens: ASK_RESERVED_INPUT_TOKENS + overrun,
        cacheReadTokens: 0,
        cacheWriteTokens: ASK_RESERVED_INPUT_TOKENS + overrun,
        outputTokens: maxOutput,
      },
    ]) {
      const reservation = await reserveBudget(maxOutput);
      expect(reservation.allowed).toBe(true);
      const { reserved, budgetKey, dailyKey } = reservation;
      expect(reserved).toBe(askReservationCost(maxOutput));
      expect(await redis.get(budgetKey)).toBe(spent + reserved);
      expect(await redis.get(dailyKey)).toBe(spent + reserved);
      await settleBudget({ reserved, budgetKey, dailyKey, ...usage });
      const actual = askBudgetCost(usage);
      const maximum = reserved + Math.max(0, actual - reserved);
      for (const key of [budgetKey, dailyKey]) {
        const settled = await redis.get(key);
        expect(settled).toBeGreaterThanOrEqual(spent);
        expect(settled).toBeLessThanOrEqual(spent + maximum);
        expect(settled).toBe(spent + actual);
      }
      spent += actual;
    }
  } finally {
    vi.useRealTimers();
  }
}
test.prop([outputBudget, inputTokens, inputTokens, outputBudget, overrunTokens])(
  'reserve and settle keep both counters nonnegative and account for at most the reservation plus overrun',
  checkSettlement,
);
it.each([[0, 0, 0, 0, 1]])('settles one token beyond a zero output budget', checkSettlement);
