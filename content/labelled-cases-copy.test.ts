import { describe, expect, it } from 'vitest';
import { aboutContent } from '@/content/about';
import { cvCopy } from '@/content/cv-copy';
import { heroContent } from '@/content/hero';
import { projects } from '@/content/projects';
import { SITE_LOCALE } from '@/content/site-locale';
import { SKILLS_LINES } from '@/scripts/codegen/discovery-copy';

const WHO_LABELLED = /human[- ]labell?(?:ed|s)|against human|with humans|humanos/i;

describe('how the site names the evaluation cases', () => {
  it.each([
    [SITE_LOCALE.en, 'calibrated against labelled cases'],
    [SITE_LOCALE.pt, 'calibrado contra casos rotulados'],
  ])('says labelled cases on the CV and the home principles (%s)', (locale, claim) => {
    expect(JSON.stringify(cvCopy[locale])).toContain(claim);
    expect(JSON.stringify(aboutContent[locale])).toContain(claim);
  });

  it('says labelled cases in the discovery file', () => {
    expect(SKILLS_LINES.join('\n')).toContain('calibrated against labelled cases');
  });

  it('says nothing about who labelled them', () => {
    const published = JSON.stringify([aboutContent, cvCopy, heroContent, projects, SKILLS_LINES]);
    expect(published).not.toMatch(WHO_LABELLED);
  });
});
