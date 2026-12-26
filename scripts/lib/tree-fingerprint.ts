import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gitText } from './git.ts';

const RECORD_SEPARATOR = '\0';
const LIST_TRACKED_AND_NEW = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];

function canonical(path: string): string {
  return join(realpathSync(dirname(path)), basename(path));
}

function contentOf(path: string): string | null {
  const found = lstatSync(path, { throwIfNoEntry: false });
  if (!found) return null;
  if (found.isSymbolicLink()) return readlinkSync(path);
  if (!found.isFile()) return '';
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function treeFingerprint(
  cwd: string,
  excluded: readonly string[],
  included: (file: string) => boolean = () => true,
): string {
  const root = realpathSync(gitText(['rev-parse', '--show-toplevel'], { cwd }));
  const skipped = new Set(excluded.map((path) => canonical(resolve(cwd, path))));
  const files = gitText(LIST_TRACKED_AND_NEW, { cwd: root, trim: false })
    .split(RECORD_SEPARATOR)
    .filter(Boolean);
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    const path = join(root, file);
    if (skipped.has(path) || !included(file)) continue;
    const content = contentOf(path);
    if (content !== null) hash.update(JSON.stringify([file, content]));
  }
  return hash.digest('hex');
}
