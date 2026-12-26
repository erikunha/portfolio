import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type TypeScript from '@typescript/typescript6';
import { gitText } from '../lib/git.ts';
import type { LineRange } from './check-mutation-changed.ts';
import { runsOnlyAtLoad } from './mutation-changed-split.ts';

const TEST_FILES = ['*.test.ts', '*.test.tsx'];
const POLICY_TESTS = /^(?:__tests__\/(?:meta|ci)|scripts\/__tests__)\//;
const ROOT_ALIAS = '@/';
const RESOLVED_SUFFIXES = ['', '.ts', '.tsx', '/index.ts'];

function testFilesImporting(file: string): string[] {
  const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TypeScript;
  const imports = (test: string) =>
    ts.preProcessFile(readFileSync(test, 'utf8'), true, true).importedFiles.some(({ fileName }) => {
      let target: string;
      if (fileName.startsWith(ROOT_ALIAS)) target = fileName.slice(ROOT_ALIAS.length);
      else if (fileName.startsWith('.')) target = join(dirname(test), fileName);
      else return false;
      return RESOLVED_SUFFIXES.some((suffix) => `${target}${suffix}` === file);
    });
  return gitText(['ls-files', '-z', '--', ...TEST_FILES])
    .split('\0')
    .filter((test) => test !== '' && !POLICY_TESTS.test(test) && imports(test));
}

export async function loadTimeTests(
  file: string,
  content: string,
  range: LineRange,
): Promise<string[]> {
  return (await runsOnlyAtLoad(file, content, range)) ? testFilesImporting(file) : [];
}
