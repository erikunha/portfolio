import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { trackedFiles } from '@/scripts/lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const TEST_FILE = /\.test\.[a-z]+$/;
const LEFT_OUT_OF_MUTATION_RUNS = /^(?:__tests__\/(?:meta|ci)|scripts\/__tests__)\//;
const LISTS_THE_REPOSITORY =
  /import\s*\{[^}]*\b(?:trackedFiles|gitText)\b[^}]*\}\s*from\s*'[^']*scripts\/lib\/git'|\[\s*'ls-files'(?![^\]]*':\/)/;

function strandedListings(files: readonly { path: string; text: string }[]): string[] {
  return files
    .filter(
      ({ path, text }) => !LEFT_OUT_OF_MUTATION_RUNS.test(path) && LISTS_THE_REPOSITORY.test(text),
    )
    .map(({ path }) => path);
}

describe('tests that list the files of the repository', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('names a listing test outside the folders that a mutation run leaves out', () => {
    const imported = "import { trackedFiles } from '@/scripts/lib/git';";
    const spawned = "spawnSync('git', ['ls-files', '-z']);";
    expect(
      strandedListings([
        { path: 'app/sources.test.ts', text: imported },
        { path: 'lib/sources.test.ts', text: spawned },
        { path: '__tests__/meta/sources.test.ts', text: imported },
        { path: 'lib/top.test.ts', text: "execFileSync('git', ['ls-files', '--', ':/*.css']);" },
        { path: 'lib/plain.test.ts', text: "import { log } from '@/lib/log/log';" },
      ]),
    ).toEqual(['app/sources.test.ts', 'lib/sources.test.ts']);
  });

  it('live in those folders, because git lists no file from inside a mutation sandbox', () => {
    const tests = trackedFiles()
      .filter((file) => TEST_FILE.test(file))
      .map((path) => ({ path, text: readFileSync(path, 'utf8') }));
    expect(
      strandedListings(tests),
      'the mutation sandbox is an ignored folder, so the list is empty there: move the test to __tests__/meta',
    ).toEqual([]);
  });
});
