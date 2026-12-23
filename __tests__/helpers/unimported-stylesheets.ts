import { existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { listStylesheets, STYLESHEET_ENTRIES } from '@/scripts/lib/css-files';
import { listFiles } from '@/scripts/lib/walk';

const STYLESHEET_ROOTS = ['app', 'features', 'components', 'design-system'] as const;
const SKIPPED_DIRS = new Set(['node_modules', '.next']);
const CSS_FILE = /\.css$/;

export function findUnimportedStylesheets(
  root: string,
  entries: readonly string[] = STYLESHEET_ENTRIES,
): string[] {
  const shipped = new Set(listStylesheets(root, entries));
  return STYLESHEET_ROOTS.filter((top) => existsSync(join(root, top)))
    .flatMap((top) =>
      listFiles(join(root, top), { include: CSS_FILE, skipDirs: SKIPPED_DIRS }).map((rel) =>
        relative(root, join(root, top, rel))
          .split(sep)
          .join('/'),
      ),
    )
    .filter((file) => !shipped.has(file))
    .sort();
}
