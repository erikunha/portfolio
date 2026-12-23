import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const GATE = join(process.cwd(), 'scripts/gates/check-dead-code.ts');
const TIMEOUT_MS = 60_000;

const DEV = { vitest: '1.0.0' };

const LIVE: Record<string, string> = {
  'node_modules/vitest/package.json': JSON.stringify({ name: 'vitest', bin: 'cli.js' }),
  'package.json': JSON.stringify({
    type: 'module',
    scripts: { start: 'node main.ts', test: 'vitest run' },
    devDependencies: DEV,
  }),
  'knip.json': JSON.stringify({ entry: ['main.ts'], project: ['**/*.ts'] }),
  'main.ts': "import { used } from './lib.ts';\nused();\n",
  'lib.ts': 'export const used = () => 1;\n',
};

const created: string[] = [];

function runGate(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'dead-code-'));
  created.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return spawnSync(TSX, [GATE], { cwd: root, encoding: 'utf8' });
}

afterEach(() => {
  for (const root of created.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('the dead code gate', { timeout: TIMEOUT_MS }, () => {
  it('passes a tree where everything is reachable from production', () => {
    const result = runGate(LIVE);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('keeps test doubles that only tests import', () => {
    const result = runGate({
      ...LIVE,
      'store.fake.ts': 'export const fake = 1;\n',
      'testing/model.ts': 'export const model = 1;\n',
      'store.test.ts':
        "import { fake } from './store.fake.ts';\nimport { model } from './testing/model.ts';\nconsole.log(fake, model);\n",
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('keeps an export its own production file uses and a unit test imports', () => {
    const result = runGate({
      ...LIVE,
      'lib.ts': 'export const limit = 1;\nexport const used = () => limit;\n',
      'lib.test.ts': "import { limit } from './lib.ts';\nconsole.log(limit);\n",
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    [
      'an export nothing imports',
      { 'lib.ts': 'export const used = () => 1;\nexport const seededUnused = 2;\n' },
      'lib.ts: exports: seededUnused',
    ],
    [
      'an export only a test imports',
      {
        'lib.ts': 'export const used = () => 1;\nexport const testOnly = 2;\n',
        'lib.test.ts': "import { testOnly } from './lib.ts';\nconsole.log(testOnly);\n",
      },
      'lib.ts: exports: testOnly',
    ],
    [
      'a file only a test imports',
      {
        'orphan.ts': 'export const orphan = 1;\n',
        'orphan.test.ts': "import { orphan } from './orphan.ts';\nconsole.log(orphan);\n",
      },
      'orphan.ts: files: orphan.ts',
    ],
    [
      'a production dependency only a test imports',
      {
        'package.json': JSON.stringify({
          type: 'module',
          scripts: { start: 'node main.ts', test: 'vitest run' },
          devDependencies: DEV,
          dependencies: { 'seeded-package': '1.0.0' },
        }),
        'lib.test.ts': "import seeded from 'seeded-package';\nconsole.log(seeded);\n",
      },
      'package.json: dependencies: seeded-package',
    ],
    [
      'a dependency nothing imports',
      {
        'package.json': JSON.stringify({
          type: 'module',
          scripts: { start: 'node main.ts', test: 'vitest run' },
          devDependencies: DEV,
          dependencies: { 'seeded-package': '1.0.0' },
        }),
      },
      'package.json: dependencies: seeded-package',
    ],
  ])('fails on %s', (_name, seeded, line) => {
    const result = runGate({ ...LIVE, ...seeded });
    expect(result.stderr.split('\n')).toContain(line);
    expect(result.status).toBe(1);
  });
});
