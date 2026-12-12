import { describe, expect, it } from 'vitest';
import { projects } from './projects';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

const MAX_WORDS: Record<SiteLocale, number> = {
  [SITE_LOCALE.en]: 70,
  [SITE_LOCALE.pt]: 80,
};
const MAX_SENTENCES = 3;
const SENTENCE_END = /[.!?](?=\s|$)/g;

const wordCount = (text: string): number => text.trim().split(/\s+/).length;
const sentenceCount = (text: string): number => text.match(SENTENCE_END)?.length ?? 1;

const overBudget = (text: string, locale: SiteLocale): boolean =>
  wordCount(text) > MAX_WORDS[locale] || sentenceCount(text) > MAX_SENTENCES;

describe('project card descriptions stay short', () => {
  for (const locale of Object.values(SITE_LOCALE)) {
    for (const project of projects[locale]) {
      it(`${project.name} (${locale}) fits the word and sentence budget`, () => {
        expect(
          overBudget(project.description, locale),
          `${project.name} (${locale}) has ${wordCount(project.description)} words in ${sentenceCount(project.description)} sentences; move facts the stat chips show out of the prose or cut filler`,
        ).toBe(false);
      });
    }
  }

  it('flags a description past the word budget (negative control)', () => {
    const padded = Array.from({ length: MAX_WORDS[SITE_LOCALE.en] + 1 }, () => 'word').join(' ');
    expect(overBudget(padded, SITE_LOCALE.en)).toBe(true);
  });

  it('flags a description past the sentence budget (negative control)', () => {
    expect(overBudget('One. Two. Three. Four.', SITE_LOCALE.en)).toBe(true);
  });
});
