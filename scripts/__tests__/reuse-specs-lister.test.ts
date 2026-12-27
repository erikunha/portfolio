import { execFileSync } from 'node:child_process';
import { chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PAGE_JOBS, playwrightLister } from '../lib/reuse-specs';
import { removeTemporary, repository, SPEC_A, SPEC_B, temporary, write } from './reuse-repository';

const TIMEOUT_MS = 60_000;

const FAKE_PLAYWRIGHT = `#!/usr/bin/env node
const { readFileSync } = require('node:fs');
const specs = readFileSync('tests/e2e/listed.txt', 'utf8').trim().split('\\n');
process.stdout.write(JSON.stringify({
  config: { rootDir: process.cwd() + '/tests' },
  errors: Object.keys(process.env).filter((key) => /^(GITHUB|ACTIONS|RUNNER)_|TOKEN/.test(key)),
  suites: specs.map((file) => ({ file, specs: [] })),
}));
`;

afterAll(removeTemporary);

describe('playwrightLister', { timeout: TIMEOUT_MS }, () => {
  it('lists a shard from the files of the old tree, with no runner file or token', async () => {
    const repo = repository();
    const old = repo.commit({ 'tests/e2e/listed.txt': 'e2e/a.spec.ts\ne2e/b.spec.ts\n' });
    repo.commit({ 'tests/e2e/listed.txt': 'e2e/b.spec.ts\n' });
    const modules = temporary();
    write(modules, { 'node_modules/.bin/playwright': FAKE_PLAYWRIGHT });
    chmodSync(join(modules, 'node_modules/.bin/playwright'), 0o755);
    symlinkSync(join(modules, 'node_modules'), join(repo.root, 'node_modules'));

    const list = playwrightLister(repo.root, {
      ...process.env,
      GH_TOKEN: 'x',
      GITHUB_TOKEN: 'x',
      GITHUB_OUTPUT: '/tmp/output',
      GITHUB_ENV: '/tmp/env',
      GITHUB_PATH: '/tmp/path',
      ACTIONS_RUNTIME_TOKEN: 'x',
    });

    await expect(
      list?.({ tree: old, project: 'chromium', shard: '1/2', weights: '46:54', timed: false }),
    ).resolves.toEqual([SPEC_A, SPEC_B]);
  });

  it('lists a real shard of this repository with the installed Playwright', async () => {
    const root = join(import.meta.dirname, '../..');
    const tracked = execFileSync('git', ['ls-files', 'tests/e2e'], { cwd: root, encoding: 'utf8' });
    const webkit = PAGE_JOBS.find((job) => job.project === 'webkit-desktop');

    const listed = await playwrightLister(
      root,
      process.env,
    )?.({
      tree: 'HEAD',
      project: 'webkit-desktop',
      shard: '2/3',
      weights: webkit?.weights ?? '',
      timed: false,
    });

    expect(listed?.length).toBeGreaterThan(0);
    expect(tracked.split('\n')).toEqual(expect.arrayContaining(listed ?? []));
  });

  it('is unavailable before the dependencies are installed', () => {
    expect(playwrightLister(temporary(), process.env)).toBeNull();
  });
});
