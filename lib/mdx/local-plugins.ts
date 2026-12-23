import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PLUGIN_FILE = /(?<!\.d|\.test)\.[cm]?[jt]s$/;
const LOCKFILE = 'pnpm-lock.yaml';

export type LocalPlugin = [path: string, options: { revision: string }];

export function localPlugin(
  path: string,
  lockfile: string = join(process.cwd(), LOCKFILE),
): LocalPlugin {
  const folder = dirname(path);
  const sources = readdirSync(folder, { encoding: 'utf8', recursive: true })
    .filter((name) => PLUGIN_FILE.test(name))
    .sort()
    .map((name) => join(folder, name));
  const hash = createHash('sha256');
  for (const file of [...sources, lockfile]) hash.update(readFileSync(file));
  return [path, { revision: hash.digest('hex') }];
}
