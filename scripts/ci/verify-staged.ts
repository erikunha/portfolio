import { execFileSync } from 'node:child_process';
import { isMain } from '../lib/is-main.ts';
import { withStagedTree } from '../lib/staged-tree.ts';

const PLAN = '--plan';
const CHECKS = ['check:staged', 'gitleaks:staged'];
const TESTS = 'scripts/ci/staged-tests.ts';
const FAILURE = 1;

function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== PLAN)) {
    throw new Error('Usage: pnpm verify:staged [--plan]');
  }
  withStagedTree((cwd, env) => {
    const options = { cwd, env, stdio: 'inherit' } as const;
    if (!args.includes(PLAN)) {
      for (const check of CHECKS) execFileSync('pnpm', [check], options);
    }
    execFileSync(process.execPath, ['--import', 'tsx', TESTS, ...args], options);
  });
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = FAILURE;
  }
}
