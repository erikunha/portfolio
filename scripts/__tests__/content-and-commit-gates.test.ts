import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const VALID_MODULES = 20;
const REPO = process.cwd();
const BIN = join(REPO, 'node_modules/.bin');

const GATE = 'scripts/gates/validate-content.ts';
const GATE_FILES = [GATE, 'scripts/lib/content-files.ts', 'scripts/lib/content-basename.ts'];

let sandbox: string;

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'content-commit-gate-'));
});

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

function writeContent(name: string, headline: string): void {
  const zod = join(REPO, 'node_modules/zod/index.js');
  writeFileSync(
    join(sandbox, 'content', name),
    `import { z } from ${JSON.stringify(zod)};\nexport const copy = z.object({ headline: z.string().min(1) }).parse({ headline: ${headline} });\n`,
  );
}

function validateContent() {
  return spawnSync(join(BIN, 'tsx'), [join(sandbox, GATE)], { cwd: sandbox, encoding: 'utf8' });
}

describe('validate-content', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    for (const folder of ['content', 'scripts/gates', 'scripts/lib']) {
      mkdirSync(join(sandbox, folder), { recursive: true });
    }
    writeFileSync(join(sandbox, 'package.json'), JSON.stringify({ type: 'module' }));
    writeFileSync(
      join(sandbox, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { paths: { '@/*': [join(REPO, '*')] } } }),
    );
    for (const file of GATE_FILES) copyFileSync(join(REPO, file), join(sandbox, file));
    for (let index = 0; index < VALID_MODULES; index += 1) {
      writeContent(`copy-${index}.ts`, '"text"');
    }
  });

  it('passes valid content and fails a broken module through the gate command', () => {
    const gate = () =>
      runGate('validate-content', {
        cwd: sandbox,
        inTree: true,
        env: { TSX_TSCONFIG_PATH: join(sandbox, 'tsconfig.json') },
      });
    expect(gate().status).toBe(0);
    writeContent('broken.ts', '42');
    const { status, output } = gate();
    expect(status).toBe(1);
    expect(output).toContain('broken.ts');
  });

  it('passes a folder where every module satisfies its schema', () => {
    expect(validateContent().status).toBe(0);
  });

  it('fails on one module whose value breaks its schema and names the file', () => {
    writeContent('broken.ts', '42');
    const { status, stderr } = validateContent();
    expect(status).toBe(1);
    expect(stderr).toContain('content/broken.ts');
  });
});

describe('commitlint', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const lint = (message: string) =>
    spawnSync(join(BIN, 'commitlint'), { cwd: REPO, encoding: 'utf8', input: message });

  it('passes a conventional subject with a scope', () => {
    expect(lint('fix(contact): keep the draft after a failed send').status).toBe(0);
  });

  it.each([
    ['no scope', 'fix: keep the draft', 'scope-empty'],
    ['an unknown type', 'update(contact): keep the draft', 'type-enum'],
    ['a capitalised subject', 'fix(contact): Keep the draft', 'subject-case'],
  ])('fails a subject with %s', (_name, message, rule) => {
    const { status, stdout } = lint(message);
    expect(status).toBe(1);
    expect(stdout).toContain(rule);
  });
});

describe('the command the commitlint gate runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function lintRange(subject: string) {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: sandbox,
        env: inheritedEnvWithIsolatedGit(),
        stdio: 'pipe',
      });
    copyFileSync(join(REPO, 'commitlint.config.ts'), join(sandbox, 'commitlint.config.ts'));
    symlinkSync(join(REPO, 'node_modules'), join(sandbox, 'node_modules'));
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'chore(repo): start');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', subject);
    return runGate('commitlint', { cwd: sandbox });
  }

  it('exits 1 on a commit after origin/main that has no scope', () => {
    const { status, output } = lintRange('fix: keep the draft');

    expect(output).toContain('scope-empty');
    expect(status).toBe(1);
  });

  it('exits 0 on a conventional one', () => {
    const { status, output } = lintRange('fix(contact): keep the draft');

    expect(status, output).toBe(0);
  });
});
