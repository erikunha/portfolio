import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const BIOME_BIN = join(process.cwd(), 'node_modules', '.bin', 'biome');
const PLUGIN = 'scripts/boundaries/biome-plugin.mjs';
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const BROKEN = [
  ['kernel-up', 'lib/deep/a.ts', "import type { A } from '../../components/A';"],
  ['components-up', 'components/a.ts', "const a = require('@/app/page');"],
  ['components-up', 'components/b.ts', "export type A = import('@/features/x/a').A;"],
  ['cross-feature', 'features/one/a.ts', "import { a } from '../two/a';"],
  ['cross-feature', 'features/one/b.ts', 'export const a = () => import(`@/features/two/a`);'],
  ['server-react', 'features/one/server/a.ts', "import { cache } from 'react';"],
  ['ai-seam', 'lib/b.ts', "export * from 'ai';"],
  ['kernel-up', 'lib/c.ts', "export * as ui from '@/components/A';"],
] as const;

const ALLOWED = [
  ['lib/ok.ts', "import { a } from './deep/a';"],
  ['components/ok.ts', "import { a } from '@/lib/ok';"],
  ['features/one/ok.ts', "import { a } from './a';"],
  ['features/one/ui/ok.ts', "import { cache } from 'react';"],
  ['features/ask/server/ok.ts', "import { generateText } from 'ai';"],
  ['lib/ok.test.ts', "import { a } from '@/app/page';"],
] as const;

interface Diagnostic {
  message: string;
  location: { path: string | { file?: string } };
}

const fileOf = ({ location: { path } }: Diagnostic): string =>
  typeof path === 'string' ? path : (path.file ?? '');

describe('biome import boundary plugin', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let scratch = '';
  let diagnostics: Diagnostic[] = [];

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'biome-boundaries-'));
    const { plugins } = JSON.parse(readFileSync('biome.json', 'utf8'));
    writeFileSync(join(scratch, 'biome.json'), JSON.stringify({ plugins }));
    mkdirSync(dirname(join(scratch, PLUGIN)), { recursive: true });
    copyFileSync(PLUGIN, join(scratch, PLUGIN));
    const sources = [...BROKEN.map(([, file, source]) => [file, source] as const), ...ALLOWED];
    for (const [file, source] of sources) {
      mkdirSync(dirname(join(scratch, file)), { recursive: true });
      writeFileSync(join(scratch, file), `${source}\n`);
    }
    const run = spawnSync(BIOME_BIN, ['lint', '--only=plugin', '--reporter=json', '.'], {
      cwd: scratch,
      encoding: 'utf8',
    });
    diagnostics = JSON.parse(run.stdout).diagnostics;
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it.each(BROKEN)('reports %s in %s', (rule, file) => {
    const messages = diagnostics.filter((d) => fileOf(d) === file).map((d) => d.message);
    expect(messages).toEqual([expect.stringContaining(`boundaries/${rule}:`)]);
  });

  it.each(ALLOWED)('leaves %s alone', (file) => {
    expect(diagnostics.filter((d) => fileOf(d) === file)).toEqual([]);
  });
});
