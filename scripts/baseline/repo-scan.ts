import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitText } from '../lib/git';
import {
  hasDirective,
  hasServerOnlyImport,
  type InventoryEntry,
  USE_CLIENT,
  USE_SERVER,
} from './client-boundaries';

export interface Boundaries {
  client: InventoryEntry[];
  serverOnly: InventoryEntry[];
  useServer: InventoryEntry[];
}

const LINE_BREAK = '\n';
const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;
const TEST_FILE = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;
const HASH_ALGORITHM = 'sha256';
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

export function scanBoundaries(root: string, files: readonly string[]): Boundaries {
  const boundaries: Boundaries = { client: [], serverOnly: [], useServer: [] };
  for (const path of files) {
    if (!SCRIPT_FILE.test(path) || TEST_FILE.test(path)) continue;
    const source = readFileSync(join(root, path), TEXT_ENCODING);
    const entry = (): InventoryEntry => ({
      path,
      sha256: createHash(HASH_ALGORITHM).update(source).digest('hex'),
    });
    if (hasDirective(source, USE_CLIENT)) boundaries.client.push(entry());
    if (hasDirective(source, USE_SERVER)) boundaries.useServer.push(entry());
    if (hasServerOnlyImport(source)) boundaries.serverOnly.push(entry());
  }
  return boundaries;
}
