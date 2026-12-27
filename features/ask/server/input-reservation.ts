import { ASK_HISTORY_MAX_TOKENS } from '@/features/ask/server/conversation';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { estimateTokens } from '@/features/ask/server/token-estimate';
import {
  ASK_CACHE_WRITE_UNITS_PER_TOKEN,
  ASK_OUTPUT_UNITS_PER_TOKEN,
} from '@/features/ask/server/usage';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';

export { estimateTokens };

const REQUEST_FRAMING_TOKENS = 300;

export const ASK_RESERVED_INPUT_TOKENS =
  estimateTokens(SYSTEM_TEXT.length + ASK_MAX_QUESTION_CHARS) +
  REQUEST_FRAMING_TOKENS +
  ASK_HISTORY_MAX_TOKENS;

export function askReservationCost(maxOutputTokens: number): number {
  return (
    ASK_RESERVED_INPUT_TOKENS * ASK_CACHE_WRITE_UNITS_PER_TOKEN +
    maxOutputTokens * ASK_OUTPUT_UNITS_PER_TOKEN
  );
}
