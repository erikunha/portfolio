import { expect, it } from 'vitest';
import { HIRING_PROFILE } from '@/lib/hiring-profile';
import { heroTagline } from './hero';
import { OPEN_ROLE_TOKENS, OPEN_ROLES_SENTENCE } from './open-roles';
import { profilePresentation } from './profile';
import { SECTION_MENU_LINES } from './section-menu';
import { personSchemas } from './seo';
import { shellResponses } from './shell-commands';
import { ShellCommand } from './shell-ui';
import { SITE_LOCALES } from './site-locale';

it.each(SITE_LOCALES)('separates the public headline from the current job in %s', (locale) => {
  const { headline, title } = profilePresentation[locale];
  const person = personSchemas[locale];
  expect(person.description).toContain(headline);
  expect(person.jobTitle).toBe(title);
  const whois = shellResponses[locale].find(({ commands }) =>
    commands.includes(ShellCommand.WhoIs),
  );
  expect(whois?.text).toContain(`erik · ${headline} ·`);
});

it('presents full-stack work in both languages', () => {
  for (const locale of SITE_LOCALES) {
    const { headline, metaDescription } = profilePresentation[locale];
    expect(headline).toMatch(/full-stack/i);
    expect(heroTagline(locale)).toMatch(/Full-Stack.*React.*Node\.js.*Fastify.*PostgreSQL.*LLM/);
    expect(heroTagline(locale)).toMatch(/FRONTEND.*BACKEND.*(Applied AI|IA aplicada)/);
    expect(SECTION_MENU_LINES.bio?.[locale]).toContain(headline);
    expect(metaDescription).toMatch(/React.*Node\.js.*PostgreSQL.*(AI|IA)/);
    expect(metaDescription.length).toBeLessThanOrEqual(160);
    expect(OPEN_ROLES_SENTENCE[locale]).toMatch(/Full-Stack.*Frontend.*Backend.*(AI|IA)/);
    const response = shellResponses[locale].find(({ commands }) =>
      commands.includes(ShellCommand.WhoIs),
    );
    expect(response?.text).toMatch(/full-stack.*React.*Node\.js.*LLM/i);
  }
  expect(OPEN_ROLE_TOKENS.slice(0, 4)).toEqual([
    'full_stack_engineer',
    'frontend_engineer',
    'backend_engineer',
    'ai_engineer',
  ]);
  expect(HIRING_PROFILE.open_to).toEqual(expect.arrayContaining([...OPEN_ROLE_TOKENS]));
  expect(HIRING_PROFILE.domains).toContain('Full-stack engineering');
});
