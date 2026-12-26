import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import {
  ASK_CACHE_WRITE_UNITS_PER_TOKEN,
  ASK_OUTPUT_UNITS_PER_TOKEN,
} from '@/features/ask/server/usage';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';

const CHARS_PER_TOKEN_FLOOR = 3;
const REQUEST_FRAMING_TOKENS = 300;

export function estimateTokens(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN_FLOOR);
}

export const ASK_RESERVED_INPUT_TOKENS =
  estimateTokens(SYSTEM_TEXT.length + ASK_MAX_QUESTION_CHARS) + REQUEST_FRAMING_TOKENS;

export function askReservationCost(maxOutputTokens: number): number {
  return (
    ASK_RESERVED_INPUT_TOKENS * ASK_CACHE_WRITE_UNITS_PER_TOKEN +
    maxOutputTokens * ASK_OUTPUT_UNITS_PER_TOKEN
  );
}
