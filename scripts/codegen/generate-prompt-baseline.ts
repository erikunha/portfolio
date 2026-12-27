#!/usr/bin/env tsx
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';

const BASELINE_PATH = '__tests__/fixtures/system-prompt.baseline.txt';
const SERVER_ONLY_STUB = 'data:text/javascript,';

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier === 'server-only'
      ? { url: SERVER_ONLY_STUB, shortCircuit: true }
      : nextResolve(specifier, context),
});

const { SYSTEM_TEXT } = await import('@/features/ask/server/system-prompt');
writeFileSync(join(process.cwd(), BASELINE_PATH), SYSTEM_TEXT);
