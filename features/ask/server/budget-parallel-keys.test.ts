import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { log } from '@/lib/log/log';
import { type BudgetStore, reserveBudget, setBudgetStore, settleBudget } from './budget';

type Pending = { key: string; answer: () => void; fail: (err: Error) => void };

const MONTH = 'ask:spend:2026-11';
const DAY = 'ask:spend:day:2026-11-15';

function heldStore(dailyUsed = 0): { store: BudgetStore; pending: Pending[] } {
  const pending: Pending[] = [];
  const hold = (key: string) =>
    new Promise<void>((answer, fail) => {
      pending.push({ key, answer, fail });
    });
  const store: BudgetStore = {
    capacity: 1_000_000_000_000,
    dailyCapacity: 1_000_000_000,
    reserve: async (key) => (key === DAY ? dailyUsed : 0),
    release: hold,
    chargeOverage: hold,
  };
  return { store, pending };
}

const settle = (billedInputTokens: number) =>
  settleBudget({
    reserved: 1_000_000,
    billedInputTokens,
    outputTokens: 0,
    budgetKey: MONTH,
    dailyKey: DAY,
  });

describe('budget writes of the month and day keys', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-15T10:30:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    {
      path: 'settle refund',
      run: () => settle(0),
      dailyUsed: 0,
      message: 'budget settlement refund failed',
    },
    {
      path: 'settle overage',
      run: () => settle(1_000_000_000),
      dailyUsed: 0,
      message: 'budget settlement overage charge failed',
    },
    {
      path: 'refund of a day refusal',
      run: () => reserveBudget(512),
      dailyUsed: 2_000_000_000,
      message: 'budget reservation refund-on-reject failed',
    },
  ])(
    '$path asks for both keys before either answers and survives one failure',
    async ({ run, dailyUsed, message }) => {
      const logError = vi.spyOn(log, 'error').mockImplementation(() => undefined);
      vi.spyOn(log, 'warn').mockImplementation(() => undefined);
      const { store, pending } = heldStore(dailyUsed);
      setBudgetStore(store);
      let done = false;
      const running = run().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(0);

      expect(pending.map((call) => call.key)).toEqual([MONTH, DAY]);

      const failure = new Error('month write failed');
      pending[0]?.fail(failure);
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(false);

      pending[1]?.answer();
      await running;
      expect(logError.mock.calls).toEqual([[message, { key: MONTH, err: failure }]]);
    },
  );
});
