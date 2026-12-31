import { describe, expect, it } from 'vitest';
import { aboutContent } from './about';
import { cvDocument } from './reading-views';
import { SITE_LOCALE, SITE_LOCALES } from './site-locale';

describe.each(SITE_LOCALES)('full-stack profile (%s)', (locale) => {
  const { intro } = aboutContent[locale].whoami;
  const { summary, skills, experience } = cvDocument[locale];
  const pt = locale === SITE_LOCALE.pt;

  it('introduces frontend and backend work before the portfolio assistant', () => {
    const assistant = pt ? 'assistente deste portfólio' : 'assistant on this portfolio';
    for (const text of [intro, summary]) {
      expect(text).toMatch(/frontend.*backend/);
      expect(text).toContain(assistant);
      expect(text.indexOf('backend')).toBeLessThan(text.indexOf(assistant));
    }
  });

  it('ties the corrected count to one owner and states it once per page', () => {
    const raylu = experience.find((job) => job.company.includes('Raylu'));
    expect(raylu).toBeDefined();
    const correction = pt
      ? /filtro de equipe.*um proprietário.*14.*74/
      : /team filter.*one owner.*14.*74/;
    for (const text of [intro, summary]) {
      expect(text).toMatch(correction);
    }
    expect(raylu?.bullets.join(' ')).not.toMatch(/14.*74/);
  });

  it('leads the CV skills with product engineering and backend data work', () => {
    expect(skills.slice(0, 2).map((group) => group.items.slice(0, 3))).toEqual([
      ['TypeScript', 'React', 'Next.js'],
      ['Node.js', 'Fastify', 'PostgreSQL'],
    ]);
  });
});
