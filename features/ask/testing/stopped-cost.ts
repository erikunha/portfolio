import { ASK_RESERVED_INPUT_TOKENS, estimateTokens } from '@/features/ask/server/input-reservation';
import { askBudgetCost } from '@/features/ask/server/usage';

export function stoppedCost(received: string): number {
  return askBudgetCost({
    billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
    cacheReadTokens: 0,
    cacheWriteTokens: ASK_RESERVED_INPUT_TOKENS,
    outputTokens: estimateTokens(received.length),
  });
}
