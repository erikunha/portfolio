import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const BIOME_BIN = join(process.cwd(), 'node_modules', '.bin', 'biome');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const REFUSED = [
  "import Link from 'next/link';",
  "import Form from 'next/form';",
  "import { useRouter } from 'next/navigation';",
  "import { redirect } from 'next/navigation';",
  "import * as navigation from 'next/navigation';",
  "export * from 'next/navigation';",
  "import { useRouter } from 'next/navigation.js';",
  "import router from 'next/router';",
  "import link from 'next/dist/client/app-dir/link';",
];
const ALLOWED = "import { notFound, unstable_rethrow, usePathname } from 'next/navigation';";
const ONE_FILE_PER_RULE_BLOCK = [
  'components/a.tsx',
  'lib/a.ts',
  'lib/rate-limit/rate-limit.ts',
  'content/a.ts',
  'design-system/a.ts',
  'components/a.test.ts',
  'scripts/gates/contrast-check.ts',
];

describe('biome refuses the client router the browser build does not have', () => {
  let scratch = '';
  let refused: { file: string; line: number }[] = [];

  beforeAll(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'biome-client-router-')));
    const { linter, overrides } = JSON.parse(readFileSync('biome.json', 'utf8'));
    writeFileSync(join(scratch, 'biome.json'), JSON.stringify({ linter, overrides }));
    for (const file of ONE_FILE_PER_RULE_BLOCK) {
      mkdirSync(dirname(join(scratch, file)), { recursive: true });
      writeFileSync(join(scratch, file), [...REFUSED, ALLOWED].join('\n'));
    }
    const { stdout } = spawnSync(
      BIOME_BIN,
      ['lint', '--only=style/noRestrictedImports', '--reporter=github', '--max-diagnostics=none'],
      { cwd: scratch, encoding: 'utf8', timeout: SUBPROCESS_TEST_TIMEOUT_MS },
    );
    refused = Array.from(stdout.matchAll(/file=([^,]+),line=(\d+)/g), ([, file = '', line]) => ({
      file: relative(scratch, file),
      line: Number(line),
    }));
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it.each(ONE_FILE_PER_RULE_BLOCK)('in %s, and lets the names that work through', (file) => {
    const lines = refused.filter((one) => one.file === file).map((one) => one.line);
    expect([...new Set(lines)].sort((a, b) => a - b)).toEqual(REFUSED.map((_, at) => at + 1));
  });
});
