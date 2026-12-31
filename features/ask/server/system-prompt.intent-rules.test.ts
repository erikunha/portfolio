import { describe, expect, it } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { HIRING_ANSWER_EXAMPLE, HIRING_REASONS } from '@/content/hiring-reasons';
import { OPEN_ROLES_SENTENCE } from '@/content/open-roles';
import { SITE_LOCALE } from '@/content/site-locale';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { ASK_WHY_HIRE_MAX_WORDS } from '@/features/ask/wire/limits';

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
      'Name the role in your next question.',
      'Cite a vaga na próxima pergunta.',
      'never asks which role it is',
    ]) {
      expect(rule).toContain(wording);
    }
  });

  it('asks for no reply it cannot read', () => {
    expect(SYSTEM_TEXT).not.toContain('Ask at most one question back');
    expect(SYSTEM_TEXT).toContain('This wins over the short-fragment rule.');
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'shows a %s why-hire example that keeps its own rule',
    (locale) => {
      const example = HIRING_ANSWER_EXAMPLE[locale];
      expect(intentRule('Why hire him')).toContain(example);
      expect(example.split(/\s+/).length).toBeLessThanOrEqual(ASK_WHY_HIRE_MAX_WORDS);
      const [address = ''] = /https:[^)]+/.exec(example) ?? [];
      expect(SYSTEM_TEXT).toContain(`: ${address}\n`);
      for (const figure of example.replace(address, '').match(/\d+(?:[.,]\d+)?/g) ?? []) {
        expect(HIRING_REASONS.join('\n'), figure).toContain(figure.replace(',', '.'));
      }
    },
  );

  it('backs every figure of a hiring reason with another line of the record, and links each reason', () => {
    const section = HIRING_REASONS.join('\n');
    const elsewhere = HIRING_REASONS.reduce((text, line) => text.replace(line, ''), SYSTEM_TEXT);
    const figures = section.match(/\d+(?:\.\d+)?(?:%|M\+|\+)?/g) ?? [];
    expect(figures.length).toBeGreaterThan(0);
    for (const figure of figures) expect(elsewhere, figure).toContain(figure);
    for (const line of HIRING_REASONS) {
      const [, name = ''] = / Link: (.+)\.$/.exec(line) ?? [];
      expect(SYSTEM_TEXT, line).toContain(
        name === 'the CV' ? '\n- CV (English): http' : `\n- ${name}: http`,
      );
    }
  });

  it('has the skills answer name the frontend and backend stacks and applied AI', () => {
    const rule = intentRule('His strongest skills');
    for (const name of [
      'React',
      'Next.js',
      'TypeScript',
      'Fastify',
      'TypeORM',
      'PostgreSQL',
      'applied AI engineering',
    ]) {
      expect(rule).toContain(name);
    }
  });

  it('has the roles answer name every open role', () => {
    for (const roles of Object.values(OPEN_ROLES_SENTENCE)) {
      expect(intentRule('Which roles he is open to')).toContain(roles);
    }
  });

  it('has the hiring terms answer say yes to each engagement in both languages', () => {
    const rule = intentRule('Hiring terms');
    for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
      expect(rule).toContain(contactCopy[locale].timezone.facts.engagementValue);
    }
  });
});
