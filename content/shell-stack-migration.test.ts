import { expect, it } from 'vitest';
import { shellResponses } from './shell-commands';
import { ShellCommand } from './shell-ui';
import { SITE_LOCALES } from './site-locale';

it.each(SITE_LOCALES)(
  'names both ends of the Venturus migration in cat stack.md (%s)',
  (locale) => {
    const stack = shellResponses[locale].find(({ commands }) =>
      commands.includes(ShellCommand.Stack),
    );
    expect(stack?.text).toMatch(/mongodb → postgresql(?: etl)? \(venturus\)/i);
  },
);
