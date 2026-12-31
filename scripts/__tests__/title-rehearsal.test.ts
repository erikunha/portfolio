import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as currentTitles from '@/content/profile-title';
import { DERIVED_STEPS } from '../codegen/regenerate';

const ROOT = join(import.meta.dirname, '../..');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const TITLE_SOURCE = 'content/profile-title.ts';
const PROBE = 'title-probe.mts';
const COPIED = [
  'app',
  'components',
  'content',
  'design-system',
  'features',
  'lib',
  'public',
  'scripts',
  'README.md',
  'package.json',
  'tsconfig.json',
];

const NEW: Record<keyof typeof currentTitles, string> = {
  PROFILE_TITLE: 'Lead Yak Shaver',
  PROFILE_TITLE_PT: 'Chefe de Tosa de Iaques',
  HEADLINE_TITLE: 'Yak Barber',
  HEADLINE_TITLE_PT: 'Barbeiro de Iaques',
};

const EXPECTED: Record<string, readonly string[]> = {
  'public/llms.txt': [
    `# Erik Cunha · ${NEW.HEADLINE_TITLE}`,
    `- Current title: ${NEW.PROFILE_TITLE}`,
  ],
  'public/.well-known/agent.json': [
    `"title": "${NEW.PROFILE_TITLE}"`,
    `Erik Cunha, ${NEW.HEADLINE_TITLE}.`,
  ],
  'public/.well-known/ard.json': [`Erik Cunha, ${NEW.HEADLINE_TITLE}:`],
  'README.md': [`**Erik Cunha, ${NEW.HEADLINE_TITLE}.**`],
};

let copy = '';

function runInCopy(script: string): string {
  const result = spawnSync(join(ROOT, 'node_modules/.bin/tsx'), [script], {
    cwd: copy,
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

// behavioral-test-allow: the artifacts under test are the files the generators write in the copy.
const inCopy = (path: string): string => readFileSync(join(copy, path), 'utf8');

function valueInCopy<T>(imports: string, expression: string): T {
  writeFileSync(
    join(copy, PROBE),
    `${imports}\nprocess.stdout.write(JSON.stringify(${expression}));\n`,
  );
  return JSON.parse(runInCopy(PROBE)) as T;
}

beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'title-rehearsal-'));
  for (const entry of COPIED) cpSync(join(ROOT, entry), join(copy, entry), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'));

  const source = Object.entries(NEW)
    .map(([name, title]) => `export const ${name} = '${title}';\n`)
    .join('');
  writeFileSync(join(copy, TITLE_SOURCE), source);

  runInCopy('scripts/codegen/generate-discovery-files.ts');
}, SUBPROCESS_TEST_TIMEOUT_MS);

afterAll(() => {
  rmSync(copy, { recursive: true, force: true });
});

describe('a new title in content/profile-title.ts', () => {
  it.each(Object.entries(EXPECTED))('reaches %s', (path, fragments) => {
    for (const fragment of fragments) expect(inCopy(path)).toContain(fragment);
  });

  it('asks about the headline as a target role in the ARD catalog', () => {
    expect(inCopy('public/.well-known/ard.json')).toContain(
      'Is Erik Cunha available for a yak barber role?',
    );
  });

  it('leaves no generated file outside this rehearsal', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    const generated = valueInCopy<string[]>(
      "import { renderDiscoveryFiles } from './scripts/codegen/generate-discovery-files.ts';",
      'Object.keys(renderDiscoveryFiles())',
    );
    expect(generated.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('reaches the social image and marks the committed one as stale', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    const og = valueInCopy<{ html: string; stale: boolean }>(
      "import { buildOgHtml, isOgImageStale } from './scripts/codegen/generate-og-image.ts';",
      '{ html: buildOgHtml(), stale: isOgImageStale() }',
    );
    expect(og.html).toContain(`<div class="title">${NEW.HEADLINE_TITLE}</div>`);
    expect(og.stale).toBe(true);
  });

  it('reaches the CV summary in both languages', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
    const [english, portuguese] = valueInCopy<string[]>(
      "import { cvCopy } from './content/cv-copy.ts';",
      '[cvCopy.en.summary, cvCopy.pt.summary]',
    );
    expect(english).toMatch(/^Lead yak shaver with /);
    expect(portuguese).toMatch(/^Chefe de tosa de iaques com /);
  });

  it('is written by the regeneration command', () => {
    expect(DERIVED_STEPS.map(({ command }) => command)).toEqual(
      expect.arrayContaining(['generate:discovery', 'generate:og']),
    );
  });
});
