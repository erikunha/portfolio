import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';

const entry = join(process.cwd(), 'scripts/ci/staged-tests.ts');
let cwd: string;
const write = (file: string, source: string) => writeFileSync(join(cwd, file), source);
const git = (...args: string[]) => execFileSync('git', args, { cwd, env: hermeticEnv() });
function run(...args: string[]) {
  const env = hermeticEnv({ HEAVY_LOCK_FILE: join(cwd, 'test.lock'), UNIT_SHARD: '1/9' });
  Reflect.deleteProperty(env, 'NODE_ENV');
  const result = spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
    cwd,
    encoding: 'utf8',
    env,
  });
  return { code: result.status, output: result.stdout + result.stderr };
}

describe('staged Vitest selection', { timeout: 30_000 }, () => {
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'staged-selection-'));
    symlinkSync(join(process.cwd(), 'node_modules'), join(cwd, 'node_modules'));
    git('init', '-q');
    write('detail.ts', 'export const value = 1;');
    write('public.ts', "export { value } from './detail';");
    write(
      'consumer.test.ts',
      "import { it, expect } from 'vitest'; import { value } from './public'; it('consumer', () => expect(value).toBe(1));",
    );
    write('unrelated.test.ts', "throw new Error('unrelated test ran');");
    git('add', 'detail.ts', 'public.ts', 'consumer.test.ts', 'unrelated.test.ts');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  });
  afterEach(() => rmSync(cwd, { recursive: true, force: true }));

  it('plans transitive consumers and changed tests without executing or expanding to every test on a manifest change', () => {
    write('detail.ts', 'export const value = 2;');
    write('new case.test.ts', "throw new Error('ran during plan');");
    write('package.json', '{}');
    git('add', 'detail.ts', 'new case.test.ts', 'package.json');
    const plan = run('--plan');
    expect(plan.output).toContain('test consumer.test.ts');
    expect(plan.output).toContain('test new case.test.ts');
    expect(plan.output).toContain('package.json');
    expect(plan.output).not.toContain('unrelated.test.ts');
    expect(plan.code).toBe(0);
  });

  it('selects the locale check for a new content module without selecting unrelated tests', () => {
    const localeTest = 'content/pt-copy.test.ts';
    mkdirSync(join(cwd, 'content'));
    mkdirSync(join(cwd, '__tests__/helpers'), { recursive: true });
    copyFileSync(join(process.cwd(), localeTest), join(cwd, localeTest));
    copyFileSync(join(process.cwd(), 'tsconfig.json'), join(cwd, 'tsconfig.json'));
    write('__tests__/helpers/pt-copy.ts', 'export {};');
    write('content/kept-terms.ts', 'export {};');
    git('add', 'content', 'tsconfig.json', '__tests__/helpers/pt-copy.ts');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');

    write('guide.md', 'unrelated');
    git('add', 'guide.md');
    const docs = run('--plan');
    expect(docs.code, docs.output).toBe(0);
    expect(docs.output).toContain('No related unit tests');

    write('content/locale-probe.ts', "export const label = { en: 'Close', pt: 'Close' };");
    git('add', 'content/locale-probe.ts');
    const plan = run('--plan');
    expect(plan.code, plan.output).toBe(0);
    expect(plan.output).toContain('changed content/locale-probe.ts');
    expect(plan.output).not.toContain('unrelated.test.ts');
    expect(plan.output).toContain(`test ${localeTest}`);
  });

  it('fails on an affected assertion and passes after correction without running unrelated tests', () => {
    write('detail.ts', 'export const value = 2;');
    git('add', 'detail.ts');
    const failure = run();
    expect(failure.output).toContain('consumer.test.ts');
    expect(failure.code).toBe(1);
    write('detail.ts', 'export const value = 1 as const;');
    git('add', 'detail.ts');
    expect(run().code).toBe(0);
  });

  it('starts the test environment when the Git client supplies no mode', () => {
    write(
      'mode.test.ts',
      "import { it, expect } from 'vitest'; it('mode', () => expect(process.env.NODE_ENV).toBe('test'));",
    );
    git('add', 'mode.test.ts');
    const result = run();
    expect(result.output).toContain('test mode.test.ts');
    expect(result.code, result.output).toBe(0);
  });

  it('reports no related test for a non-imported document without starting the suite', () => {
    write(' guide.md', 'fixture');
    git('add', ' guide.md');
    const result = run();
    expect(result.output).toContain('changed  guide.md');
    expect(result.output).toContain('No related unit tests');
    expect(result.code).toBe(0);
  });
});
