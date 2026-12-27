const CHARS_PER_TOKEN_FLOOR = 3;

export function estimateTokens(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN_FLOOR);
}
