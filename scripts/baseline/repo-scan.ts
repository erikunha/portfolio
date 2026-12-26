import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitText } from '../lib/git';
import { hasDirective, USE_CLIENT } from './client-boundaries';

const LINE_BREAK = '\n';
const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;
const TEXT_ENCODING = 'utf8';

const UNTRACKED_ARGS = ['--others', '--exclude-standard'];

export function repoFiles(root: string, { untracked = true } = {}): string[] {
  const listed = gitText(
    [
      '-c',
      'core.quotepath=off',
      'ls-files',
      '--cached',
      '--deduplicate',
      ...(untracked ? UNTRACKED_ARGS : []),
    ],
    { cwd: root },
  );
  return listed
    .split(LINE_BREAK)
    .filter((path) => path !== '' && existsSync(join(root, path)))
    .sort();
}

export function clientFiles(root: string, files: readonly string[]): string[] {
  return files.filter(
    (path) =>
      SCRIPT_FILE.test(path) &&
      !TEST_FILE.test(path) &&
      hasDirective(readFileSync(join(root, path), TEXT_ENCODING), USE_CLIENT),
  );
}
