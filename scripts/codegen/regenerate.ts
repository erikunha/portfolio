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
  { command: 'generate:city-shaders', writes: 'features/home/github/engine/shaders.ts' },
  { command: 'generate:lastmod', writes: 'lib/discovery/sitemap-lastmod.json' },
  {
    command: 'baseline:docs --only client-boundaries,gate-scan-counts',
    writes: 'docs/generated',
  },
  {
    command: 'generate:og',
    writes: 'public/og.png and public/og-pt.png, only when their inputs changed',
  },
  {
    command: 'generate:prompt-baseline',
    writes:
      '__tests__/fixtures/system-prompt.baseline.txt, read its diff: the model gets this text',
  },
];

export const REGENERATE_COMMAND = 'pnpm regenerate';

export const NEEDS_BUILD =
  'not run: docs/generated/route-table.md needs a build. Run `pnpm build && pnpm baseline:docs`.';

export const MANUAL_REFRESH: readonly string[] = [
  'by decision: the accepted Semgrep findings. Run `pnpm lint:semgrep:baseline --update --why "<reason>"`.',
  'by decision: a lower gate scan floor. Run `pnpm baseline:docs --only gate-scan-counts --allow-lower`.',
  'by decision: scripts/gates/ratchet.json, edited by hand. Run `pnpm check:ratchet` to read the counts.',
  'needs Chromium: the brand icons. Run `pnpm generate:icons`.',
  'needs a new Next.js: its small client router. Run `pnpm next:client-router <next folder>`, step 6 of docs/07-workflows.md.',
  'needs a build: the page outlines. Run `pnpm test:e2e --project=chromium tests/e2e/contracts/aria-structure.spec.ts --update-snapshots`.',
  'needs a build: the screenshots. Run `pnpm test:e2e` as the visual-baseline-regen skill says.',
];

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
  for (const line of MANUAL_REFRESH) print(line);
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
