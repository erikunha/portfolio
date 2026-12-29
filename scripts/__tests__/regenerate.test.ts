import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import {
  DERIVED_STEPS,
  MANUAL_REFRESH,
  NEEDS_BUILD,
  REGENERATE_COMMAND,
  regenerate,
} from '../codegen/regenerate';
import { GATES } from '../gates/manifest';

const { scripts } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const ASSET_GENERATORS = ['generate:og', 'generate:icons'];
const REMOTE_SNAPSHOTS = ['generate:github-city', 'publish:github-city'];
const CODEGEN = /scripts\/(?:codegen|baseline)\/(?!regenerate|capture|compare|classify)/;
const FRAMEWORK_GENERATORS = ['next:client-router'];
const names = DERIVED_STEPS.map(({ command }) => command.split(' ')[0] ?? '');

describe('pnpm regenerate', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('names only scripts that exist, and every text generator in package.json', () => {
    const generators = Object.keys(scripts).filter(
      (name) =>
        !name.startsWith('check:') &&
        !ASSET_GENERATORS.includes(name) &&
        !FRAMEWORK_GENERATORS.includes(name) &&
        !REMOTE_SNAPSHOTS.includes(name) &&
        CODEGEN.test(scripts[name] ?? ''),
    );
    expect(names.filter((name) => scripts[name] === undefined)).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(generators));
  });

  it('is the script that the stale derived-file checks tell the reader to run', () => {
    expect(scripts[REGENERATE_COMMAND.replace('pnpm ', '')]).toContain(
      'scripts/codegen/regenerate.ts',
    );
    expect(GATES.find(({ id }) => id === 'check:decisions-index')?.remediation).toContain(
      REGENERATE_COMMAND,
    );
  });

  it('refreshes the sitemap ledger after the step that writes a page', () => {
    expect(names.indexOf('generate:lastmod')).toBeGreaterThan(names.indexOf('changelog:sync'));
  });

  it('rewrites a stale prompt baseline, and a second run changes nothing', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'regenerate-'));
    const baseline = join(sandbox, '__tests__/fixtures/system-prompt.baseline.txt');
    mkdirSync(join(baseline, '..'), { recursive: true });
    writeFileSync(baseline, 'stale');
    const runPromptStep = (command: string) => {
      if (command !== 'generate:prompt-baseline') return 0;
      const script = scripts[command]?.replace('tsx ', '') ?? '';
      const tsx = join(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
      const tsconfig = join(process.cwd(), 'tsconfig.json');
      const args = [tsx, '--tsconfig', tsconfig, join(process.cwd(), script)];
      return spawnSync(process.execPath, args, { cwd: sandbox, stdio: 'inherit' }).status ?? 1;
    };
    const run = () => {
      expect(regenerate(runPromptStep, () => undefined)).toBe(0);
      return readFileSync(baseline, 'utf8');
    };
    try {
      expect(run()).toBe(SYSTEM_TEXT);
      expect(run()).toBe(SYSTEM_TEXT);
    } finally {
      rmSync(sandbox, { recursive: true });
    }
  });

  it('runs each asset generator or names the command that does', () => {
    const covered = [
      ...names,
      ...MANUAL_REFRESH.map((line) => /`pnpm ([a-z0-9:-]+)/.exec(line)?.[1]),
    ];
    expect(covered).toEqual(expect.arrayContaining([...ASSET_GENERATORS, ...FRAMEWORK_GENERATORS]));
  });

  it('names what it leaves to a decision or a build, with the command for each', () => {
    const lines: string[] = [];
    regenerate(
      () => 0,
      (line) => lines.push(line),
    );
    expect(lines).toEqual(expect.arrayContaining([NEEDS_BUILD, ...MANUAL_REFRESH]));
    for (const line of MANUAL_REFRESH) {
      const [, script = ''] = /`pnpm ([a-z0-9:-]+)/.exec(line) ?? [];
      expect(Object.keys(scripts), line).toContain(script);
    }
  });

  it('runs every step, reports the one that failed and says what needs a build', () => {
    const ran: string[] = [];
    const lines: string[] = [];
    const code = regenerate(
      (command) => {
        ran.push(command);
        return command === 'changelog:sync' ? 1 : 0;
      },
      (line) => lines.push(line),
    );
    expect(code).toBe(1);
    expect(ran).toEqual(DERIVED_STEPS.map(({ command }) => command));
    expect(lines.filter((line) => line.startsWith('FAILED'))).toHaveLength(1);
    expect(lines).toContain(NEEDS_BUILD);
    expect(
      regenerate(
        () => 0,
        () => undefined,
      ),
    ).toBe(0);
  });
});
