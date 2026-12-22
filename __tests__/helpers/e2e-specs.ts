import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles } from '@/scripts/lib/walk';

export const E2E_SPEC_ROOT = 'tests/e2e';

export const E2E_SPEC_FLOOR = 174;

const SPEC_FILE = /\.spec\.ts$/;
const SKIPPED_DIRS = new Set(['node_modules']);

export function listE2eSpecs(root: string): string[] {
  const directory = join(root, E2E_SPEC_ROOT);
  if (!existsSync(directory)) throw new Error(`${E2E_SPEC_ROOT} does not exist under ${root}`);
  return listFiles(directory, { include: SPEC_FILE, skipDirs: SKIPPED_DIRS }).map(
    (rel) => `${E2E_SPEC_ROOT}/${rel.split('\\').join('/')}`,
  );
}
