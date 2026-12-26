import { describe, expect, it } from 'vitest';
import { atSentenceStart, withArticle, withinSentence } from './title-forms';

describe('a title written into a sentence', () => {
  it('keeps the first capital at the start of a sentence', () => {
    expect(atSentenceStart('Senior Software Engineer')).toBe('Senior software engineer');
    expect(atSentenceStart('Engenheiro de Software Sênior')).toBe('Engenheiro de software sênior');
  });

  it('is lowercase inside a sentence and keeps acronyms', () => {
    expect(withinSentence('Senior Software Engineer')).toBe('senior software engineer');
    expect(withinSentence('Senior AI Engineer')).toBe('senior AI engineer');
    expect(atSentenceStart('AI Engineer')).toBe('AI engineer');
  });

  it('takes the article its first sound asks for', () => {
    expect(withArticle('senior software engineer')).toBe('a senior software engineer');
    expect(withArticle('AI engineer')).toBe('an AI engineer');
  });
});
