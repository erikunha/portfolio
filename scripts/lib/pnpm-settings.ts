import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const PNPM_SETTINGS_FILE = 'pnpm-workspace.yaml';

export interface PnpmSettings {
  overrides?: Record<string, string>;
  patchedDependencies?: Record<string, string>;
  allowBuilds?: Record<string, unknown>;
  auditConfig?: { ignoreGhsas?: string[] };
}

export function readPnpmSettings(root: string): PnpmSettings {
  const file = join(root, PNPM_SETTINGS_FILE);
  if (!existsSync(file)) return {};
  return (parse(readFileSync(file, 'utf8')) as PnpmSettings | null) ?? {};
}
