import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';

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
  ['kernel-up', 'content/a.ts', "import { a } from '@/features/one/a';"],
  ['kernel-up', 'design-system/a.ts', "import { a } from '../components/a';"],
  ['ai-seam', 'app/a.ts', "import { generateText } from 'ai';"],
  ['features-up', 'features/one/up-alias.ts', "import { a } from '@/app/_lib/a';"],
  ['features-up', 'features/one/up-reexport.ts', "export { a } from '@/app/_lib/a';"],
  ['features-up', 'features/one/up-relative.ts', "import { a } from '../../app/_lib/a';"],
  ['features-up', 'features/one/up-type.ts', "import type { A } from '@/app/_lib/a';"],
  ['components-up', 'components/paren.ts', "const a = import(('@/app/page'));"],
  ['components-up', 'components/as.ts', "const a = import('@/app/page' as string);"],
  ['components-up', 'components/satisfies.ts', "const a = import('@/app/page' satisfies string);"],
  ['components-up', 'components/non-null.ts', "const a = import('@/app/page'!);"],
  ['components-up', 'components/assertion.ts', "const a = import(<string>'@/app/page');"],
  ['components-up', 'components/require-paren.ts', "const a = (require)('@/app/page');"],
  ['components-up', 'components/require-non-null.ts', "const a = require!('@/app/page');"],
  [
    'components-up',
    'components/require-as.ts',
    "const a = ((require as NodeRequire))(('@/app/page' as const));",
  ],
  ['kernel-up', 'lib/plugin.mjs', "import { a } from '../components/a.js';"],
  ['kernel-up', 'lib/plugin.js', "export * from '@/components/a';"],
] as const;

const ALLOWED = [
  ['lib/ok.ts', "import { a } from './deep/a';"],
  ['components/ok.ts', "import { a } from '@/lib/ok';"],
  ['features/one/ok.ts', "import { a } from './a';"],
  ['features/one/ui/ok.ts', "import { cache } from 'react';"],
  ['features/ask/server/ok.ts', "import { generateText } from 'ai';"],
  ['lib/ok.test.ts', "import { a } from '@/app/page';"],
  ['app/ok.ts', "import { a } from '@/features/one/a';"],
  ['lib/deep/parent.ts', "import { a } from '..';"],
  ['lib/deep/two.ts', "import { a } from '../../lib/ok';"],
  ['lib/deep/own.ts', "import { a } from '.';"],
  ['lib/deep/dotted.ts', "import { a } from './a.config';"],
  ['lib/deep/slash.test.ts', "import { a } from './';"],
] as const;

const MISSPELLED = [
  ['features/one/up-dots.ts', "import { a } from '@/components/../app/_lib/a';", 'features-up'],
  ['features/one/up-slash.ts', "import { a } from '@//app/_lib/a';", 'features-up'],
  ['components/dynamic-slash.ts', "export const a = () => import('@//app/page');", 'components-up'],
  ['features/one/up-dot-relative.ts', "import { a } from './../../app/_lib/a';", 'features-up'],
  ['features/one/up-back.ts', "import { a } from '../../lib/../app/_lib/a';", 'features-up'],
  ['features/one/up-double.ts', "import { a } from '..//..//app/_lib/a';", 'features-up'],
] as const;

const MISSPELLED_UNSHIPPED = [
  ['lib/dot.test.ts', "import { a } from '@/lib/./ok';"],
  ['lib/mock.test.ts', "vi.mock('@//lib/ok');"],
  ['lib/actual.test.ts', "const a = await vi.importActual('@/lib/deep/../ok');"],
  ['lib/dot-relative.test.ts', "vi.mock('./../lib/ok');"],
  ['lib/inner-dot.test.ts', "import { a } from './deep/./a';"],
] as const;

const STAGED_ARGS = (
  JSON.parse(readFileSync('package.json', 'utf8')).scripts['check:staged'] as string
)
  .split(' ')
  .slice(1);

interface Diagnostic {
  category: string;
  message: string;
  location: { path: string | { file?: string } };
}

const fileOf = ({ location: { path } }: Diagnostic): string =>
  typeof path === 'string' ? path : (path.file ?? '');

function write(dir: string, file: string, text: string): void {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

function boundaryDiagnostics(cwd: string, args: string[]): Diagnostic[] {
  const run = spawnSync(BIOME_BIN, [...args, '--reporter=json', '--max-diagnostics=500'], {
    cwd,
    env: hermeticEnv(),
    encoding: 'utf8',
  });
  const { diagnostics } = JSON.parse(run.stdout) as { diagnostics: Diagnostic[] };
  return diagnostics.filter((d) => d.category === 'plugin');
}

describe('biome import boundary plugin', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let scratch = '';
  let linted: Diagnostic[] = [];
  let staged: Diagnostic[] = [];

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'biome-boundaries-'));
    const { vcs, plugins } = JSON.parse(readFileSync('biome.json', 'utf8'));
    write(scratch, 'biome.json', JSON.stringify({ vcs, plugins }));
    mkdirSync(dirname(join(scratch, PLUGIN)), { recursive: true });
    copyFileSync(PLUGIN, join(scratch, PLUGIN));
    const sources = [
      ...BROKEN.map(([, file, source]) => [file, source] as const),
      ...MISSPELLED.map(([file, source]) => [file, source] as const),
      ...MISSPELLED_UNSHIPPED,
      ...ALLOWED,
    ];
    for (const [file, source] of sources) write(scratch, file, `${source}\n`);
    for (const args of [
      ['init', '-q'],
      ['add', '-A'],
    ]) {
      execFileSync('git', args, { cwd: scratch, env: hermeticEnv() });
    }
    linted = boundaryDiagnostics(scratch, ['lint', '--only=plugin', '.']);
    staged = boundaryDiagnostics(scratch, STAGED_ARGS);
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const messagesFor = (diagnostics: Diagnostic[], file: string) =>
    diagnostics.filter((d) => fileOf(d) === file).map((d) => d.message);

  it.each(BROKEN)('reports %s in %s', (rule, file) => {
    expect(messagesFor(linted, file)).toEqual([expect.stringContaining(`boundaries/${rule}:`)]);
  });

  it.each(BROKEN)('reports %s in %s when the commit hook checks staged files', (rule, file) => {
    expect(messagesFor(staged, file)).toEqual([expect.stringContaining(`boundaries/${rule}:`)]);
  });

  it.each(MISSPELLED)('reports the spelling and the edge of %s', (file, _source, rule) => {
    for (const found of [linted, staged]) {
      expect(messagesFor(found, file).sort()).toEqual([
        expect.stringContaining(`boundaries/${rule}:`),
        expect.stringContaining('boundaries/path-spelling:'),
      ]);
    }
  });

  it.each(MISSPELLED_UNSHIPPED)('reports the spelling of %s in an unshipped file', (file) => {
    expect(messagesFor(linted, file)).toEqual([
      expect.stringContaining('boundaries/path-spelling:'),
    ]);
  });

  it.each(ALLOWED)('leaves %s alone', (file) => {
    expect([...messagesFor(linted, file), ...messagesFor(staged, file)]).toEqual([]);
  });

  it('reports a file it cannot place under the project root instead of skipping it', () => {
    const outside = mkdtempSync(join(scratch, 'outside-'));
    const plugin = join('elsewhere', PLUGIN);
    mkdirSync(dirname(join(outside, plugin)), { recursive: true });
    copyFileSync(PLUGIN, join(outside, plugin));
    write(outside, 'biome.json', JSON.stringify({ plugins: [`./${plugin}`] }));
    write(outside, 'lib/a.ts', "import { a } from '../app/page';\n");
    const found = boundaryDiagnostics(outside, ['lint', '--only=plugin', 'lib/a.ts']);
    expect(found.map((d) => d.message)).toEqual([
      expect.stringContaining('boundaries/outside-root:'),
    ]);
  });
});
