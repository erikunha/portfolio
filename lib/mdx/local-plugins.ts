import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type LocalPlugin = [path: string, options: { revision: string }];

export function localPlugin(path: string): LocalPlugin {
  return [path, { revision: createHash('sha256').update(readFileSync(path)).digest('hex') }];
}
