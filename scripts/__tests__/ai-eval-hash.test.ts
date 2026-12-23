import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { AI_EVAL_HASH_PATHSPECS, aiEvalHash, aiEvalInputFiles } from '../ci/ai-eval-hash.ts';
import { AI_PATHS } from '../ci/detect-changes-paths.ts';
import { trackedFiles } from '../lib/git.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const TEST_FILE = /(?:^|\/)(?:__tests__|testing)\/|\.(?:test|spec|e2e)\.tsx?$/;

function lock(entries: Record<string, string>): string {
  const packages = Object.entries(entries)
    .map(([name, version]) => `  ${name}@${version}:\n    resolution: {integrity: sha512-x}\n`)
    .join('\n');
  return `lockfileVersion: '9.0'\n\npackages:\n\n${packages}`;
}

describe('the eval hash inputs on the real repository', () => {
  it('are the detect-changes ai path set, not a second list', () => {
    expect(AI_EVAL_HASH_PATHSPECS).toEqual(AI_PATHS);
  });

  it('are exactly the tracked non-test files those pathspecs select, since a test file cannot change model output', () => {
    const files = aiEvalInputFiles({ root: process.cwd() });
    expect(files).toEqual(
      [...trackedFiles([...AI_PATHS])].filter((file) => !TEST_FILE.test(file)).sort(),
    );
    expect(files).toEqual(
      expect.arrayContaining([
        'evals/ask/runner.ts',
        'evals/ask/corpus.ts',
        'features/ask/server/model.ts',
        '.github/workflows/ai-eval.yml',
      ]),
    );
    expect(files).not.toContain('app/page.tsx');
    expect(files).not.toContain('.github/workflows/ci.yml');
  });
});

describe('aiEvalHash', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const pathspecs = ['features/ask/', 'evals/ask/runner.ts'];

  function inRepository(
    files: Record<string, string>,
    body: (dir: string, hash: () => string) => void,
  ): void {
    const dir = mkdtempSync(join(tmpdir(), 'ai-eval-hash-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, env: inheritedEnvWithIsolatedGit() });
    const write = (path: string, text: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    try {
      git('init', '-b', 'main');
      for (const [path, text] of Object.entries(files)) write(path, text);
      git('add', '-A');
      body(dir, () => aiEvalHash({ root: dir, pathspecs }).hash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const base = {
    'features/ask/server/model.ts': 'export const MODEL = "a";\n',
    'evals/ask/runner.ts': 'export {};\n',
    'app/page.tsx': 'export default null;\n',
    'pnpm-lock.yaml': lock({ ai: '7.0.164', react: '19.2.0' }),
  };

  function change(dir: string, path: string, text: string): void {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    execFileSync('git', ['add', path], { cwd: dir, env: inheritedEnvWithIsolatedGit() });
  }

  it('is a stable sha256 for unchanged content', () => {
    inRepository(base, (_dir, hash) => {
      expect(hash()).toMatch(SHA256_HEX);
      expect(hash()).toBe(hash());
    });
  });

  it('changes when a file under an ai pathspec changes', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      change(dir, 'features/ask/server/model.ts', 'export const MODEL = "b";\n');
      expect(hash()).not.toBe(before);
    });
  });

  it('changes when a new file appears under an ai pathspec', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      change(dir, 'features/ask/server/extra.ts', 'export {};\n');
      expect(hash()).not.toBe(before);
    });
  });

  it('does not change when a file outside every ai pathspec changes', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      change(dir, 'app/page.tsx', 'export default 1;\n');
      expect(hash()).toBe(before);
    });
  });

  it('does not depend on the commit, only on the content', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      execFileSync('git', ['-c', 'user.email=t@t.dev', '-c', 'user.name=t', 'commit', '-m', 'x'], {
        cwd: dir,
        env: inheritedEnvWithIsolatedGit(),
      });
      expect(hash()).toBe(before);
    });
  });

  it('changes when the resolved version of an ai dependency changes', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      change(dir, 'pnpm-lock.yaml', lock({ ai: '7.0.165', react: '19.2.0' }));
      expect(hash()).not.toBe(before);
    });
  });

  it('does not change when an unrelated dependency moves', () => {
    inRepository(base, (dir, hash) => {
      const before = hash();
      change(dir, 'pnpm-lock.yaml', lock({ ai: '7.0.164', react: '19.3.0' }));
      expect(hash()).toBe(before);
    });
  });
});

describe('ai-eval-hash CLI', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('writes the hash to GITHUB_OUTPUT and names it in the log', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ai-eval-hash-cli-'));
    const out = join(dir, 'gh_output');
    try {
      const stdout = execFileSync('node', [resolve(process.cwd(), 'scripts/ci/ai-eval-hash.ts')], {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: inheritedEnvWithIsolatedGit({ GITHUB_OUTPUT: out }),
      });
      const written = readFileSync(out, 'utf8').trim();
      expect(written).toMatch(/^hash=[0-9a-f]{64}$/);
      expect(stdout).toContain(written.slice('hash='.length));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
