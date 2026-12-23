import { describe, expect, it } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { OPEN_ROLES_SENTENCE } from '@/content/open-roles';
import { SITE_LOCALE } from '@/content/site-locale';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

function intentRule(opening: string): string {
  const start = SYSTEM_TEXT.indexOf(`\n- ${opening}`);
  expect(start, `no intent rule opens with "${opening}"`).toBeGreaterThanOrEqual(0);
  return SYSTEM_TEXT.slice(start + 1, SYSTEM_TEXT.indexOf('\n- ', start + 1));
}

describe('intent rules of the ask prompt', () => {
  it('gives the why-hire answer its opening and its role question in both languages', () => {
    const rule = intentRule('Why hire him');
    for (const wording of [
      "Erik's strongest case is",
      'O argumento mais forte do Erik é',
      'Which role are you hiring for?',
      'Para qual vaga seria?',
    ]) {
      expect(rule).toContain(wording);
    }
  });

  it('has the skills answer name the frontend stack and applied AI', () => {
    const rule = intentRule('His strongest skills');
    for (const name of ['React', 'Next.js', 'TypeScript', 'applied AI engineering']) {
      expect(rule).toContain(name);
    }
  });

  it('has the roles answer name every open role', () => {
    expect(intentRule('Which roles he is open to')).toContain(OPEN_ROLES_SENTENCE[SITE_LOCALE.en]);
  });

  it('has the hiring terms answer say yes to each engagement in both languages', () => {
    const rule = intentRule('Hiring terms');
    for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
      expect(rule).toContain(contactCopy[locale].timezone.facts.engagementValue);
    }
  });
});
