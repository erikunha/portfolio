import { describe, expect, it } from 'vitest';
import { proseComments, scannedSources } from '../gates/check-comments';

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

  it('does not read a // inside a string, a template, a URL or a regular expression as a comment', () => {
    const source = [
      "const url = 'https://example.com/a';",
      'const t = `see // not a comment`;',
      'const re = /^https?:\\/\\//;',
      'const half = 10 / 2; const quarter = half / 2;',
    ].join('\n');
    expect(lines('x.ts', source)).toEqual([]);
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
