import { relative, resolve } from 'node:path';
import { createVitest } from 'vitest/node';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { createHeavyLock } from '../lib/machine-lock.ts';

const PLAN = '--plan';
const NUL = '\0';
const FAILURE = 1;
const LABEL = 'verify:staged';

async function main() {
  const root = process.cwd();
  const changed = gitText(['diff', '--cached', '--name-only', '--no-renames', '-z', '--'], {
    trim: false,
    strictUtf8: true,
  })
    .split(NUL)
    .filter(Boolean);
  for (const file of changed) console.log(`changed ${file}`);
  if (!changed.length) {
    console.log('No staged changes.');
    return;
  }

  Object.assign(process.env, { NODE_ENV: 'test', TEST: 'true', VITEST: 'true' });
  delete process.env.UNIT_SHARD;
  const plan = process.argv.includes(PLAN);
  if (!plan) {
    const refusal = await createHeavyLock()(LABEL);
    if (refusal) throw new Error(refusal);
  }
  const vitest = await createVitest({ root, run: true, watch: false });
  try {
    vitest.config.forceRerunTriggers = [];
    vitest.config.related = changed.map((file) => resolve(root, file));
    const specs = await vitest.getRelevantTestSpecifications();
    for (const spec of specs) console.log(`test ${relative(root, spec.moduleId)}`);
    if (!specs.length)
      console.log('No related unit tests. Check indirect consumers before committing.');
    if (plan || !specs.length) return;
    await vitest.standalone();
    const result = await vitest.runTestSpecifications(specs);
    if (result.unhandledErrors.length || result.testModules.some((test) => test.ok() === false)) {
      process.exitCode = FAILURE;
    }
  } finally {
    await vitest.close();
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = FAILURE;
  });
}
