import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { byLocale, isKeptWithin, localeCopyProblems } from '@/__tests__/helpers/pt-copy';
import { isKeptAsWritten } from './kept-terms';

const MODULE_NAMES = readdirSync(join(process.cwd(), 'content'))
  .filter((file) => file.endsWith('.ts') && !/(?:\.test|\.schema|^schemas)\.ts$/.test(file))
  .filter((file) => !file.startsWith('_') && file !== 'schema-primitives.ts')
  .map((file) => file.slice(0, -'.ts'.length));

const WHOLE_SITE_TIMEOUT_MS = 30_000;

const planted = (en: unknown, pt: unknown) => localeCopyProblems({ en, pt }, 'planted');

describe('every text a page can show has both languages', () => {
  it('finds Portuguese for each text, translated, with no common English word', {
    timeout: WHOLE_SITE_TIMEOUT_MS,
  }, async () => {
    const problems: string[] = [];
    for (const name of MODULE_NAMES) {
      const module: Record<string, unknown> = await import(`./${name}.ts`);
      for (const [exported, value] of Object.entries(module)) {
        problems.push(...localeCopyProblems(byLocale(value), `${name}.${exported}`));
      }
    }

    expect(MODULE_NAMES.length).toBeGreaterThan(1);
    expect(problems).toEqual([]);
  });

  it('reports a planted mistake of each kind', () => {
    expect(planted({ close: 'Close' }, {})).toEqual(['planted.close: no Portuguese for "Close"']);
    expect(planted('Testing', 'Testing')).toEqual(['planted: not translated: "Testing"']);
    expect(planted('Loading the shell', 'Loading shell')).toEqual([
      'planted: English word "Loading" in "Loading shell"',
    ]);
    expect(planted('Send your message', 'Envie your mensagem')).toEqual([
      'planted: English word "your" in "Envie your mensagem"',
    ]);
  });

  it('reports a signed number written with a point on the Portuguese side', () => {
    expect(planted({ peak: '-0.3' }, { peak: '-0.3' })).toEqual([
      'planted.peak: decimal point in "-0.3"',
    ]);
    expect(planted({ peak: '-0.3' }, { peak: '-0,3' })).toEqual([]);
    expect(planted({ loudness: '-14' }, { loudness: '-14' })).toEqual([]);
  });

  it('calls a text that takes the language to build it', () => {
    const greeting = (locale: string) => (locale === 'pt' ? 'Close' : 'Shut');

    expect(localeCopyProblems(byLocale(greeting), 'planted')).toEqual([
      'planted: English word "Close" in "Close"',
    ]);
  });

  it('accepts names, commands and units, and nothing else', () => {
    expect(isKeptAsWritten('React · Node.js · 40 ms')).toBe(true);
    expect(isKeptAsWritten('$ git log --oneline')).toBe(true);
    expect(isKeptAsWritten('React is fast')).toBe(false);
    expect(isKeptAsWritten('clear', true)).toBe(true);
    expect(isKeptAsWritten('Clear', true)).toBe(false);
    expect(isKeptAsWritten('timeout')).toBe(false);
  });

  it.each([
    'Master',
    'Limit',
    'Room',
    'Rest',
    'contact',
    'privacy',
    'history',
    'date',
    'community',
  ])(
    'reports the English label "%s" on both pages, though a name or a command has those letters',
    (label) => {
      expect(planted(label, label)).toEqual([`planted: not translated: "${label}"`]);
    },
  );

  it('accepts a command word only where the text is marked or written as a command', () => {
    expect(planted({ command: 'contact' }, { command: 'contact' })).toEqual([]);
    expect(planted({ label: 'contact' }, { label: 'contact' })).toEqual([
      'planted.label: not translated: "contact"',
    ]);
    expect(isKeptAsWritten('LS -LA ~/RESPONSIBILITIES')).toBe(true);
    expect(isKeptAsWritten('privacy forget --all')).toBe(true);
    expect(isKeptAsWritten('contact')).toBe(false);
  });

  it.each([
    '$ history -5',
    '# Whoami',
    'erik@portfolio · contact',
    '(HEAD -> main, tag: v8.0)',
    'kernel: ',
    'cert/',
    'edu/',
    'qrencode -o links.png',
  ])('reads "%s" as written like a command', (line) => {
    expect(isKeptAsWritten(line)).toBe(true);
  });

  it('accepts a technology in its own case, in capitals or in a line with no capital', () => {
    expect(isKeptAsWritten('Express · EXPRESS · MASTER · REST')).toBe(true);
    expect(isKeptAsWritten('fastify, express, next.js')).toBe(true);
    expect(isKeptAsWritten('Fastify and Rest')).toBe(false);
  });

  it('accepts a piece of a longer name, and no other piece of that text', () => {
    expect(isKeptWithin('VAULT_', 'VAULT_OF_LOCI')).toBe(true);
    expect(isKeptWithin('Services · 2022', 'WES verified · World Education Services · 2022')).toBe(
      true,
    );
    expect(isKeptWithin('verified', 'WES verified · World Education Services · 2022')).toBe(false);
    expect(isKeptWithin('Services', 'World Education Services and other Services')).toBe(false);
    expect(isKeptWithin('absent', 'VAULT_OF_LOCI')).toBe(false);
  });
});
