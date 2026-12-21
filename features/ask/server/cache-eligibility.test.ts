import { describe, expect, it } from 'vitest';
import {
  CHARS_PER_TOKEN_CEILING,
  HAIKU_CACHE_MIN_TOKENS,
  isCacheEligible,
  promptTokensLowerBound,
} from '@/features/ask/server/cache-eligibility';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

describe('lib/ask/cache-eligibility', () => {
  it('rejects a prompt of 2000 characters, because that is at most 400 tokens', () => {
    expect(isCacheEligible('x'.repeat(2000))).toBe(false);
  });

  it('rejects a prompt one token short of the Haiku 5.5 minimum', () => {
    const justShort = 'x'.repeat(HAIKU_CACHE_MIN_TOKENS * CHARS_PER_TOKEN_CEILING - 1);
    expect(promptTokensLowerBound(justShort)).toBe(HAIKU_CACHE_MIN_TOKENS - 1);
    expect(isCacheEligible(justShort)).toBe(false);
  });

  it('accepts a prompt that reaches the minimum even at the sparsest tokenization', () => {
    expect(isCacheEligible('x'.repeat(HAIKU_CACHE_MIN_TOKENS * CHARS_PER_TOKEN_CEILING))).toBe(
      true,
    );
  });

  it('holds the shipped system prompt above the Haiku 5.5 minimum cacheable prefix', () => {
    expect(
      isCacheEligible(SYSTEM_TEXT),
      `SYSTEM_TEXT is ${SYSTEM_TEXT.length} characters, a lower bound of ${promptTokensLowerBound(SYSTEM_TEXT)} tokens against the ${HAIKU_CACHE_MIN_TOKENS}-token minimum: below it the cacheControl marker is silently ignored and every request pays full input price`,
    ).toBe(true);
  });
});
