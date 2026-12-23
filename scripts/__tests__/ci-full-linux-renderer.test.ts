import { expect, it } from 'vitest';
import { containerEnv, dockerRunArgs } from '../ci/ci-full-linux';

it('limits the software renderer to one thread in the Linux Playwright container', () => {
  const args = dockerRunArgs({
    root: '/repo',
    workDir: '/tmp/ci-full',
    stageId: 'linux-e2e-webkit-mobile',
    project: 'webkit-mobile',
    image: 'playwright',
    volume: 'node-modules',
    runId: 1,
    origin: 'http://localhost:4321',
    env: containerEnv({}, '10.1.2'),
    specs: [],
  });
  const environment = args.flatMap((arg, index) => (arg === '-e' ? [args[index + 1]] : []));

  expect(environment).toContain('LP_NUM_THREADS=1');
});
