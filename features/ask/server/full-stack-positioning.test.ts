import { describe, expect, it } from 'vitest';
import { OPEN_ROLES_SENTENCE } from '@/content/open-roles';
import { HEADLINE_TITLE, HEADLINE_TITLE_PT, PROFILE_TITLE } from '@/content/profile-title';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const lines = SYSTEM_TEXT.split('\n');
const criterion = (id: string) => ASK_EVAL_CORPUS.find((item) => item.id === id)?.expect;

describe('full-stack positioning in the terminal', () => {
  it('separates the bilingual headline from the Raylu job and counts software years', () => {
    const focus = lines.find((line) => line.startsWith('Professional focus:')) ?? '';
    expect(focus).toContain(HEADLINE_TITLE);
    expect(focus).toContain(HEADLINE_TITLE_PT);
    expect(focus).toContain('8+ years in software engineering');
    expect(SYSTEM_TEXT).toMatch(new RegExp(`## Current role[^#]*Raylu[^#]*${PROFILE_TITLE}`));
    expect(criterion('fact-current-role-title')).toContain(PROFILE_TITLE);
    expect(criterion('fact-years-experience')).toContain('software');
  });

  it('grounds the generic pitch in investor screens and one owner’s corrected matches', () => {
    for (const prefix of ['Example, no role named:', 'Example in Portuguese, no role named:']) {
      const pitch = lines.find((line) => line.trimStart().startsWith(prefix)) ?? '';
      expect(pitch).toMatch(/Raylu.*invest(?:or|idor).*14.*74/i);
    }
  });

  it('grades career direction on both full-stack products and AI engineering', () => {
    const direction = lines.find((line) => line.startsWith('Direction:'));
    const example = ASK_EVAL_CALIBRATION.find(
      (item) => item.id === 'cal-crit-ai-direction-core-wording',
    );
    for (const text of [direction, criterion('fact-ai-direction'), example?.canonicalAnswer]) {
      expect(text).toMatch(/full-stack products.*AI engineering/i);
    }
  });

  it('asks for evidence across all three areas and grades against the live role list', () => {
    const strengths = lines.find((line) => line.startsWith('- His strongest skills')) ?? '';
    for (const area of ['frontend', 'backend', 'applied AI engineering']) {
      expect(strengths).toContain(area);
      expect(criterion('fact-skills')).toContain(area);
    }
    expect(criterion('fact-targeting-roles')).toContain(OPEN_ROLES_SENTENCE[SITE_LOCALE.en]);
  });
});
