import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { main } from '../ci/detect-changes';
import { trackedFiles } from '../lib/git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const REDIS_SUITES = trackedFiles(['*.redis.test.ts'], { cwd: process.cwd() });

let repo: string;
const git = (args: string[]) =>
  execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: inheritedEnvWithIsolatedGit(),
  });
const write = (rel: string, body: string) => {
  const abs = join(repo, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, body);
};

function runScenario(seed: () => void, mutate: () => void) {
  seed();
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'base']);
  const base = git(['rev-parse', 'HEAD']).trim();
  mutate();
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'head']);
  const head = git(['rev-parse', 'HEAD']).trim();
  const out = join(repo, 'gh_output');
  writeFileSync(out, '');
  let failure = '';
  const status = main({
    env: inheritedEnvWithIsolatedGit({
      EVENT_NAME: 'pull_request',
      BASE_SHA: base,
      HEAD_SHA: head,
      GITHUB_OUTPUT: out,
    }),
    cwd: repo,
    err: (text) => (failure += text),
  });
  if (status !== 0) throw new Error(failure);
  const text = readFileSync(out, 'utf8');
  const get = (k: string) =>
    /true|false/.exec(text.split('\n').find((l) => l.startsWith(`${k}=`)) ?? '')?.[0];
  return { ai: get('ai'), app: get('app'), ui: get('ui') };
}

const PKG = (extra: object = {}) =>
  JSON.stringify({ name: 'x', version: '1.0.0', browserslist: ['chrome >= 95'], ...extra });

describe('detect-changes parity (real git)', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let emptyRepository = '';
  beforeAll(() => {
    emptyRepository = mkdtempSync(join(tmpdir(), 'dc-parity-seed-'));
    repo = emptyRepository;
    git(['init', '-q']);
    git(['config', 'user.email', 't@t']);
    git(['config', 'user.name', 't']);
  });
  afterAll(() => rmSync(emptyRepository, { recursive: true, force: true }));
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'dc-parity-'));
    cpSync(emptyRepository, repo, { recursive: true });
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  const baseSeed = () => {
    write('package.json', PKG());
    write('app/page.tsx', 'export default () => null;\n');
    write('evals/ask/x.ts', 'export const x = 1;\n');
    write('README.md', 'hi\n');
  };

  it('row 5: evals-only change -> ui suppressed by exclude', () => {
    // behavioral-test-allow: the scenario runs in a temporary repository and reads its own output
    expect(runScenario(baseSeed, () => write('evals/ask/x.ts', 'export const x = 2;\n'))).toEqual({
      ai: 'true',
      app: 'true',
      ui: 'false',
    });
  });

  it('row 6: evals + app change -> ui stays true (exclude does not suppress)', () => {
    expect(
      // behavioral-test-allow: the scenario runs in a temporary repository and reads its own output
      runScenario(baseSeed, () => {
        write('evals/ask/x.ts', 'export const x = 2;\n');
        write('app/page.tsx', 'export default () => null; // edit\n');
      }),
    ).toEqual({ ai: 'true', app: 'true', ui: 'true' });
  });

  it('row 7: browserslist bump (no other diff) -> ui re-armed via render slice', () => {
    expect(
      runScenario(baseSeed, () => write('package.json', PKG({ browserslist: ['chrome >= 96'] }))),
    ).toEqual({ ai: 'false', app: 'true', ui: 'true' });
  });

  it('row 8: override bump in pnpm-workspace.yaml (no lock diff) -> ui re-armed via render slice', () => {
    const seed = () => {
      baseSeed();
      write('pnpm-workspace.yaml', 'minimumReleaseAge: 1\noverrides:\n  zod: ^4.4.0\n');
    };
    expect(
      runScenario(seed, () =>
        write('pnpm-workspace.yaml', 'minimumReleaseAge: 1\noverrides:\n  zod: ^4.4.3\n'),
      ),
    ).toEqual({ ai: 'false', app: 'true', ui: 'true' });
  });

  it('row 8b: another pnpm-workspace.yaml setting -> ui stays unarmed', () => {
    const seed = () => {
      baseSeed();
      write('pnpm-workspace.yaml', 'minimumReleaseAge: 1\noverrides:\n  zod: ^4.4.0\n');
    };
    expect(
      runScenario(seed, () =>
        write('pnpm-workspace.yaml', 'minimumReleaseAge: 2\noverrides:\n  zod: ^4.4.0\n'),
      ),
    ).toEqual({ ai: 'false', app: 'true', ui: 'false' });
  });

  const redisJobStarts = (seed: () => void, mutate: () => void): boolean => {
    runScenario(seed, mutate);
    return readFileSync(join(repo, 'gh_output'), 'utf8').includes('contact=true\n');
  };

  it('finds the Redis suites by their file names', () => {
    expect(REDIS_SUITES).toContain('scripts/__tests__/contact-redis-seed.redis.test.ts');
  });

  it.each(REDIS_SUITES)('an edit of the Redis suite %s alone starts the Redis job', (suite) => {
    const seed = () => {
      baseSeed();
      write(suite, 'export const x = 1;\n');
    };
    expect(redisJobStarts(seed, () => write(suite, 'export const x = 2;\n'))).toBe(true);
  });

  it('a change of allowBuilds in pnpm-workspace.yaml starts the Redis job', () => {
    const seed = () => {
      baseSeed();
      write('pnpm-workspace.yaml', 'allowBuilds:\n  esbuild: true\n');
    };
    expect(
      redisJobStarts(seed, () => write('pnpm-workspace.yaml', 'allowBuilds:\n  esbuild: false\n')),
    ).toBe(true);
  });

  it('an edit that no Redis suite depends on leaves the Redis job off', () => {
    expect(redisJobStarts(baseSeed, () => write('README.md', 'hello\n'))).toBe(false);
  });

  it('a settings key in a form the reader does not read fails the run, with no selection', () => {
    const seed = () => {
      baseSeed();
      write('pnpm-workspace.yaml', 'overrides:\n  zod: ^4.4.0\n');
    };
    expect(() =>
      runScenario(seed, () => write('pnpm-workspace.yaml', '"overrides":\n  zod: ^4.4.3\n')),
    ).toThrow('pnpm-workspace.yaml line 1');
    expect(readFileSync(join(repo, 'gh_output'), 'utf8')).toBe('');
  });

  it('row 9: package.json absent at BASE (added) -> null fallback, no throw', () => {
    const seedNoPkg = () => {
      write('app/page.tsx', 'export default () => null;\n');
      write('README.md', 'hi\n');
    };
    expect(runScenario(seedNoPkg, () => write('package.json', PKG()))).toEqual({
      ai: 'false',
      app: 'true',
      ui: 'true',
    });
  });

  it('row 10: lighthouserc.json only -> app yes, ui no (app-minus-ui member)', () => {
    expect(
      runScenario(
        () => {
          baseSeed();
          write('lighthouserc.json', '{}\n');
        },
        () => write('lighthouserc.json', '{ "x": 1 }\n'),
      ),
    ).toEqual({ ai: 'false', app: 'true', ui: 'false' });
  });

  it('row 11: docs-only -> all false', () => {
    expect(runScenario(baseSeed, () => write('README.md', 'bye\n'))).toEqual({
      ai: 'false',
      app: 'false',
      ui: 'false',
    });
  });
});
