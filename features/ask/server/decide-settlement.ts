import type { CacheTokenCounts, ReservationUsage } from '@/features/ask/server/budget';
import { ASK_RESERVED_INPUT_TOKENS, estimateTokens } from '@/features/ask/server/input-reservation';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';

export type SettledUsage = CacheTokenCounts & {
  resolved: boolean;
  billedInputTokens: number;
  outputTokens: number;
};

export type SettlementInput = {
  usage: SettledUsage;
  upstreamFailed: boolean;
  usageRejected: boolean;
  guardAborted: boolean;
  stoppedByServer: boolean;
  receivedChars: number;
};

export type SettlementDecision = ReservationUsage | 'none' | null;

function knownUsage(receivedChars: number): ReservationUsage {
  return {
    billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
    cacheReadTokens: 0,
    cacheWriteTokens: ASK_RESERVED_INPUT_TOKENS,
    outputTokens: Math.min(ASK_MAX_OUTPUT_TOKENS, estimateTokens(receivedChars)),
  };
}

export function decideSettlement(input: SettlementInput): SettlementDecision {
  const { usage, receivedChars } = input;
  if (usage.resolved) {
    return {
      billedInputTokens: usage.billedInputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
    };
  }
  const failedBeforeAnyOutput = input.upstreamFailed && input.usageRejected && receivedChars === 0;
  if (failedBeforeAnyOutput) return 'none';
  if (input.guardAborted || input.upstreamFailed) return null;
  if (input.stoppedByServer || receivedChars === 0) return knownUsage(receivedChars);
  return null;
}

export type ChargedTokens = {
  inputTokens: number;
  outputTokens: number;
  tokensEstimated?: true;
};

const WHOLE_RESERVATION = {
  billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
  outputTokens: ASK_MAX_OUTPUT_TOKENS,
};

export function chargedTokens(usage: SettledUsage, decision: SettlementDecision): ChargedTokens {
  if (usage.resolved) {
    return { inputTokens: usage.billedInputTokens, outputTokens: usage.outputTokens };
  }
  if (decision === 'none') return { inputTokens: 0, outputTokens: 0 };
  const { billedInputTokens, outputTokens } = decision ?? WHOLE_RESERVATION;
  return { inputTokens: billedInputTokens, outputTokens, tokensEstimated: true };
}
