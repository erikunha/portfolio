import { describe, expect, it } from 'vitest';
import { judgedCriterion, overStatedLimit, wordCeilingOf } from '@/evals/ask/word-limit';
import { ASK_LONG_ANSWER_WORDS } from '@/features/ask/wire/limits';

const STATED = 'Names the employer. Stays within 3 words.';

describe('the word limit an item states', () => {
  it('is left out of the criterion the judge reads, since the judge does not count', () => {
    expect(judgedCriterion(STATED)).toBe('Names the employer.');
  });

  it('fails an answer over it and says by how much', () => {
    expect(overStatedLimit(STATED, 'one two three four')).toBe('4 words, over the limit of 3');
  });

  it('passes an answer at it, punctuation not counted as a word', () => {
    expect(overStatedLimit(STATED, 'one, two - three .')).toBeNull();
  });

  it('fails nothing for an item that states none, whatever the length', () => {
    const long = 'word '.repeat(ASK_LONG_ANSWER_WORDS + 1);
    expect(wordCeilingOf('Names the employer.')).toBe(ASK_LONG_ANSWER_WORDS);
    expect(overStatedLimit('Names the employer.', long)).toBeNull();
  });
});
