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
    expect(withinSentence('Senior DevOps Engineer')).toBe('senior DevOps engineer');
    expect(atSentenceStart('MLOps Engineer')).toBe('MLOps engineer');
  });

  it('handles each part of a hyphenated title without losing acronyms', () => {
    expect(withinSentence('Senior Full-Stack Engineer')).toBe('senior full-stack engineer');
    expect(atSentenceStart('Full-Stack Engineer')).toBe('Full-stack engineer');
    expect(withinSentence('AI-Assisted DevOps')).toBe('AI-assisted DevOps');
  });

  it('takes the article its first sound asks for', () => {
    expect(withArticle('senior software engineer')).toBe('a senior software engineer');
    expect(withArticle('AI engineer')).toBe('an AI engineer');
    expect(withArticle('ML engineer')).toBe('an ML engineer');
    expect(withArticle('LLM engineer')).toBe('an LLM engineer');
    expect(withArticle('SRE')).toBe('an SRE');
    expect(withArticle('UX engineer')).toBe('a UX engineer');
    expect(withArticle('DevOps engineer')).toBe('a DevOps engineer');
  });
});
