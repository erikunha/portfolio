#!/usr/bin/env tsx
import { spawnSync } from 'node:child_process';
import { isMain } from '../lib/is-main.ts';

export interface DerivedStep {
  command: string;
  writes: string;
}

export const DERIVED_STEPS: readonly DerivedStep[] = [
  { command: 'decisions:index', writes: 'DECISIONS.md, docs/decisions/closed-months.md' },
  { command: 'changelog:sync', writes: 'the design-system changelog page' },
  { command: 'docs:feature-map', writes: 'docs/feature-map.md' },
  { command: 'generate:discovery', writes: 'public/llms.txt and its siblings' },
  { command: 'generate:lastmod', writes: 'lib/discovery/sitemap-lastmod.json' },
  {
    command: 'baseline:docs --only client-boundaries,gate-scan-counts',
    writes: 'docs/generated',
  },
  { command: 'generate:og', writes: 'public/og.png, only when its inputs changed' },
];

export const REGENERATE_COMMAND = 'pnpm regenerate';

export const NEEDS_BUILD =
  'not run: docs/generated/route-table.md needs a build. Run `pnpm build && pnpm baseline:docs`.';

const PNPM = 'pnpm';
const FAILURE_EXIT_CODE = 1;

export type RunStep = (command: string) => number;

export function regenerate(run: RunStep, print: (line: string) => void): number {
  const failed = DERIVED_STEPS.filter(({ command, writes }) => {
    const ok = run(command) === 0;
    print(`${ok ? 'wrote' : 'FAILED'}  ${writes} (${PNPM} ${command})`);
    return !ok;
  });
  print(NEEDS_BUILD);
  return failed.length === 0 ? 0 : FAILURE_EXIT_CODE;
}

function runPnpm(command: string): number {
  const result = spawnSync(PNPM, ['--silent', ...command.split(' ')], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return result.status ?? FAILURE_EXIT_CODE;
}

if (isMain(import.meta.url)) {
  process.exitCode = regenerate(runPnpm, (line) => process.stdout.write(`${line}\n`));
}
