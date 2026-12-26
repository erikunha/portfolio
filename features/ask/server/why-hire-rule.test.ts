import { describe, expect, it } from 'vitest';
import { WORD_LIMITS } from '@/evals/ask/corpus';
import {
  ASK_FIRST_ANSWER_MAX_WORDS,
  ASK_FIRST_ANSWER_MIN_WORDS,
  ASK_WHY_HIRE_MAX_WORDS,
} from '@/features/ask/wire/limits';

describe('the why-hire intent rule', () => {
  it('caps the answer below the first-answer band so a long answer still lands under the eval ceiling', () => {
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeGreaterThan(ASK_FIRST_ANSWER_MIN_WORDS);
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeLessThan(ASK_FIRST_ANSWER_MAX_WORDS);
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeLessThan(WORD_LIMITS.whyHire.caseCeiling);
  });
});
