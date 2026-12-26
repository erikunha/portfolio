import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { proseComments, scannedSources } from '../gates/check-comments';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const slot = (code: string): string => `\${${code}}`;
const lines = (file: string, text: string): number[] =>
  proseComments(file, text).map((comment) => comment.line);

describe('the comment gate', () => {
  it('fails a line comment, a block comment and a JSX comment of prose', () => {
    const source = [
      'const a = 1; // the answer',
      '/* explains b */',
      'const b = 2;',
      'export const c = <div>{/* a note */}</div>;',
    ].join('\n');
    expect(lines('x.tsx', source)).toEqual([1, 2, 4]);
  });

  it('passes the machine directives and a shebang', () => {
    const source = [
      '#!/usr/bin/env node',
      '/// <reference types="vitest" />',
      '// biome-ignore lint/style/noProcessEnv: the env module reads it',
      '// behavioral-test-allow: the file is the artifact',
      '// @ts-expect-error the type is wrong on purpose',
      'export const x = <div>{/* biome-ignore lint/a11y/useAltText: decorative */}</div>;',
    ].join('\n');
    expect(lines('x.tsx', source)).toEqual([]);
  });

  it('passes the bundler directive that keeps a read out of the server trace, and no other use of its name', () => {
    const source = [
      'const file = join(/* turbopackIgnore: true */ root, name);',
      '/* turbopackIgnore is why this works */',
    ].join('\n');
    expect(lines('x.ts', source)).toEqual([2]);
  });

  it('does not read a // inside a string, a template, a URL or a regular expression as a comment', () => {
    const source = [
      "const url = 'https://example.com/a';",
      'const t = `see // not a comment`;',
      'const re = /^https?:\\/\\//;',
      'const half = 10 / 2; const quarter = half / 2;',
    ].join('\n');
    expect(lines('x.ts', source)).toEqual([]);
  });

  it('does not read a // inside JSX text, an attribute, a URL or a JSX template as a comment', () => {
    const source = [
      'export const a = <p>see // this and /* that */</p>;',
      'export const b = <p>https://example.com/*</p>;',
      'export const c = <a href="//example.com">{`/* t */`}</a>;',
    ].join('\n');
    expect(lines('x.tsx', source)).toEqual([]);
  });

  it('does not read template text after a substitution or a character class as a comment', () => {
    const source = [
      `const t = \`a ${slot('b')} // c ${slot('d')} /* e */\`;`,
      'const re = /[//]*\\/*/;',
    ].join('\n');
    expect(lines('x.ts', source)).toEqual([]);
  });

  it('finds a comment deep in a file that also holds comment openers in strings', () => {
    const source = [
      "const url = 'https://example.com';",
      'export function f(a: string) {',
      '  return [',
      '    {',
      `      g: () => \`${slot('a /* in a substitution */')}\`,`,
      '      h: call(a, /* between arguments */ url),',
      '    },',
      '  ];',
      '  // before a closing brace',
      '}',
      'const last = 1;',
      '',
      '   // at the end of the file',
    ].join('\n');
    expect(lines('x.ts', source)).toEqual([5, 6, 9, 13]);
  });

  it('finds a comment that follows a block comment or a shebang', () => {
    expect(lines('x.ts', 'const a = 1; /* one *//* two */')).toEqual([1, 1]);
    expect(lines('x.ts', '#!/usr/bin/env node\n// prose')).toEqual([2]);
    expect(lines('x.ts', '// biome-ignore lint/x: y\n// prose\nconst a = 1;')).toEqual([2]);
    expect(lines('x.ts', '\u200b\u0085// prose')).toEqual([1]);
  });

  it('reports nothing for a file without a comment opener', () => {
    expect(lines('x.ts', 'const half = 10 / 2;\nconst a = half * 2;')).toEqual([]);
  });
});

describe('the files the comment gate scans', () => {
  it('holds production code, scripts and configs to the gate and counts test code apart', () => {
    expect(
      scannedSources([
        'lib/a.ts',
        'components/B/B.tsx',
        'scripts/gates/x.ts',
        'vitest.config.ts',
        'lib/a.test.ts',
        'tests/e2e/x.spec.ts',
        'tests/support/fake.ts',
        '__tests__/meta/y.test.ts',
        'components/B/B.e2e.ts',
        'next-env.d.ts',
        'README.md',
      ]),
    ).toEqual({
      source: ['lib/a.ts', 'components/B/B.tsx', 'scripts/gates/x.ts', 'vitest.config.ts'],
      tests: [
        'lib/a.test.ts',
        'tests/e2e/x.spec.ts',
        'tests/support/fake.ts',
        '__tests__/meta/y.test.ts',
        'components/B/B.e2e.ts',
      ],
    });
  });
});

describe('the command check:comments runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('exits 1 and names a prose comment in a tracked source, and 0 without one', () => {
    const root = mkdtempSync(join(tmpdir(), 'comment-gate-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, env: inheritedEnvWithIsolatedGit() });
    const check = () => runGate('check:comments', { cwd: root });
    git('init', '-q');
    writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
    git('add', '-A');
    const clean = check();
    writeFileSync(join(root, 'a.ts'), 'export const a = 1; // the answer\n');
    const seeded = check();
    rmSync(root, { recursive: true, force: true });

    expect(clean.status, clean.output).toBe(0);
    expect(seeded.output).toContain('a.ts:1 // the answer');
    expect(seeded.status).toBe(1);
  });
});
