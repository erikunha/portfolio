import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { childEnv } from '@/scripts/ci/ci-full-run';
import { createHeavyLock, LOCK_WAIT_ENV } from '@/scripts/lib/machine-lock';

const REFUSED_EXIT = 3;
const NESTED_TIMEOUT_MS = 30_000;
const IDLE_MS = 60_000;
const SURVIVOR_LIFE_MS = 2 * IDLE_MS;

const [exitWith = '0', mode = ''] = process.argv.slice(2);
const claim = createHeavyLock();
const refusal = await claim('contender');

function nested(env: NodeJS.ProcessEnv): string {
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', fileURLToPath(import.meta.url), '0'],
    { encoding: 'utf8', env, input: '', timeout: NESTED_TIMEOUT_MS },
  );
  return run.stdout.trim();
}

const noWait = { [LOCK_WAIT_ENV]: '0' };

if (refusal === undefined) {
  if (mode === 'nest') process.stdout.write(`nested ${nested({ ...process.env, ...noWait })}\n`);
  if (mode === 'nest-stage') process.stdout.write(`nested ${nested(childEnv({ env: noWait }))}\n`);
  if (mode === 'survivor') {
    const idle = `setTimeout(() => undefined, ${SURVIVOR_LIFE_MS})`;
    const survivor = spawn(process.execPath, ['-e', idle], { stdio: 'ignore', detached: true });
    survivor.unref();
    process.stdout.write(`survivor ${survivor.pid}\n`);
  }
  process.stdout.write(`held ${process.pid} ${Date.now()}\n`);
  process.stdin.on('end', () => process.exit(Number(exitWith)));
  process.stdin.resume();
} else {
  process.stdout.write(`refused ${refusal}\n`);
  process.exit(REFUSED_EXIT);
}
