import { describe, expect, it } from 'vitest';
import { ANSWER_WORD_CEILING } from '@/content/ask-eval-corpus';
import { READING_PATHS } from '@/content/reading-paths';
import { social } from '@/content/social';
import {
  ASK_FIRST_ANSWER_MAX_WORDS,
  ASK_FIRST_ANSWER_MIN_WORDS,
  ASK_WHY_HIRE_MAX_WORDS,
} from '@/lib/ask/limits';
import { SYSTEM_TEXT } from '@/lib/ask/system-prompt';

const WHY_HIRE_MARKER = '- Why hire him, in any wording and in any language';
const NEXT_BULLET_MARKER = '\n- Who he is, or an overview:';

const whyHireRule = (): string => {
  const start = SYSTEM_TEXT.indexOf(WHY_HIRE_MARKER);
  const end = SYSTEM_TEXT.indexOf(NEXT_BULLET_MARKER, start);
  return SYSTEM_TEXT.slice(start, end);
};

describe('the why-hire intent rule', () => {
  it('caps the answer below the first-answer band so a long answer still lands under the eval ceiling', () => {
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeGreaterThan(ASK_FIRST_ANSWER_MIN_WORDS);
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeLessThan(ASK_FIRST_ANSWER_MAX_WORDS);
    expect(ASK_WHY_HIRE_MAX_WORDS).toBeLessThan(ANSWER_WORD_CEILING);
  });

  it('states the cap as words and as three short sentences', () => {
    expect(whyHireRule()).toContain(`${ASK_WHY_HIRE_MAX_WORDS} words in all`);
    expect(whyHireRule()).toContain('three sentences');
  });

  it('names the CV address as the link to use when no project fits', () => {
    expect(whyHireRule()).toContain(`${social.site}${READING_PATHS.cv}`);
  });

  it('treats a bare why as this question and puts the role question last', () => {
    expect(whyHireRule()).toContain('"why?"');
    expect(whyHireRule()).toContain('the role question last');
  });

  it('treats a kind of candidate, not a named person, as this question', () => {
    expect(whyHireRule()).toContain('a kind of candidate');
  });
});

describe('the assistant-cost rule', () => {
  it('sends only the cost cap and rate limit questions to LinkedIn as not on record', () => {
    expect(SYSTEM_TEXT).toContain('those two figures only');
  });
});
