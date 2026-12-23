import { type BudgetStore, setBudgetStore } from '@/features/ask/server/budget';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';

export { setBudgetStore };

export function createEvalBudgetStore(requests: number): BudgetStore {
  const used = new Map<string, number>();
  const capacity = requests * askReservationCost(ASK_MAX_OUTPUT_TOKENS);
  return {
    capacity,
    dailyCapacity: capacity,
    async reserve(budgetKey, tokens) {
      const total = (used.get(budgetKey) ?? 0) + tokens;
      used.set(budgetKey, total);
      return total;
    },
    async release(budgetKey, tokens) {
      used.set(budgetKey, (used.get(budgetKey) ?? 0) - tokens);
    },
    chargeOverage: async () => undefined,
  };
}
