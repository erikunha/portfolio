import { describe, expect, it } from 'vitest';
import { HEADLINE_TITLE, HEADLINE_TITLE_PT, PROFILE_TITLE } from '@/content/profile-title';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const rule = (start: string) =>
  SYSTEM_TEXT.split('\n').find((line) => line.trimStart().startsWith(start));

describe('the facts available at the point of each answer', () => {
  it('leads identity and the overview with the bilingual professional headline', () => {
    const identity = SYSTEM_TEXT.split('## Identity\n')[1]?.split('\n')[0];
    for (const headline of [HEADLINE_TITLE, HEADLINE_TITLE_PT]) {
      expect(identity).toContain(headline);
      expect(rule('Structure:')).toContain(headline);
    }
    expect(SYSTEM_TEXT.split('## Current role')[1]?.split('##')[0]).toContain(PROFILE_TITLE);
  });

  it('pairs each strength with its own proof', () => {
    const skills = rule('- His strongest skills');
    expect(skills).toMatch(/frontend.*React.*investor/i);
    expect(skills).toMatch(/backend.*Fastify.*TypeORM.*PostgreSQL.*14.*74/i);
    expect(skills).toMatch(/applied AI engineering.*portfolio.*eval/i);
  });

  it('requires independent review when explaining how agents write code', () => {
    expect(rule('- How he uses AI to write code')).toContain(
      'reviewer who did not write the change',
    );
  });

  it('resolves ordinals in an unnumbered list without treating history as evidence', () => {
    expect(rule('- Follow-ups:')).toMatch(/count.*comma-separated list/i);
    expect(rule('- Earlier messages')).toContain('never a source of facts');
  });

  it('corrects a misquoted answer and asks for clarification only when needed', () => {
    const followUp = rule('- Follow-ups:');
    expect(followUp).toMatch(/misquotes.*restate what you said.*correct the claim/i);
    expect(followUp).toMatch(/no earlier answer.*say so/i);
    expect(followUp).toContain('ask which subject is meant');
    expect(rule('Scope:')).toMatch(/For this redirect only, do not ask/i);
  });

  it('separates work for a bank from employment at the bank', () => {
    expect(rule('- Experience with a technology')).toMatch(/Itaú Unibanco.*Zup Innovation/);
  });
});
