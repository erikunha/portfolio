import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  chainLeaves,
  coveredByCi,
  QUALITY_FAST_CI_ONLY_STEPS,
} from '@/__tests__/helpers/ci-parity';
import { DOC_NAMES } from '../baseline/docs';
import { parseWorkflow } from '../ci/ci-workflow';
import { prepareHooks } from '../install/prepare-hooks';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOT = process.cwd();
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const ciText = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const workflow = parseWorkflow(ciText);
const BIOME_BIN = join(ROOT, 'node_modules/.bin/biome');
const WARN_ONLY_SOURCE = 'const value: string | undefined = undefined;\nexport const x = value!;\n';

describe('quality-fast steps are reproduced by the local verify chain', () => {
  const steps = (workflow.jobs['quality-fast']?.steps ?? []).filter(
    (s) => s.run !== undefined && s.uses === undefined,
  );

  it('finds the quality-fast steps', () => {
    expect(steps.length).toBeGreaterThan(10);
  });

  it('has every quality-fast step in verify or in the named exception list', () => {
    const leaves = chainLeaves(pkg.scripts, 'ci:local');
    const missing = steps
      .filter((s) => !QUALITY_FAST_CI_ONLY_STEPS.has(s.name ?? ''))
      .filter((s) => !leaves.some((leaf) => coveredByCi(leaf, [s.run?.trim() ?? ''], pkg.scripts)))
      .map((s) => s.name);
    expect(
      missing,
      'a CI step missing from verify passes locally and fails in CI. Add it to verify or to QUALITY_FAST_CI_ONLY_STEPS with its reason',
    ).toEqual([]);
  });

  it('keeps no exception for a step that no longer exists', () => {
    const names = new Set(steps.map((s) => s.name));
    const stale = [...QUALITY_FAST_CI_ONLY_STEPS.keys()].filter((name) => !names.has(name));
    expect(stale).toEqual([]);
  });

  it('gates the DECISIONS index in verify and in quality-fast', () => {
    expect(chainLeaves(pkg.scripts, 'ci:local')).toContain('pnpm check:decisions-index');
    expect(steps.map((s) => s.run?.trim())).toContain('pnpm check:decisions-index');
  });

  it('checks every generated inventory: two in verify and quality-fast, the route table after the build', () => {
    const inventories = 'pnpm check:baseline-docs';
    const routeTable = 'pnpm check:route-table';
    expect(chainLeaves(pkg.scripts, 'ci:local')).toContain(inventories);
    expect(steps.map((s) => s.run?.trim())).toContain(inventories);
    const build = (workflow.jobs.build?.steps ?? []).map((s) => s.run?.trim());
    expect(build.indexOf('pnpm build')).toBeGreaterThan(-1);
    expect(build.indexOf(routeTable)).toBeGreaterThan(build.indexOf('pnpm build'));
    const checked = ['check:baseline-docs', 'check:route-table'].flatMap(
      (name) => /--check --only (\S+)$/.exec(pkg.scripts[name] ?? '')?.[1]?.split(',') ?? [],
    );
    expect(checked.sort()).toEqual([...DOC_NAMES].sort());
  });

  it('runs the coverage threshold in verify', () => {
    expect(chainLeaves(pkg.scripts, 'ci:local')).toContain('pnpm test:coverage');
  });
});

describe('local verify commands are reproduced by the CI workflow', () => {
  const runs = Object.values(workflow.jobs).flatMap((job) =>
    job.steps.flatMap((step) => (step.run ? [step.run.trim()] : [])),
  );

  it('has every verify command and the dead code check in a CI step', () => {
    const required = [...chainLeaves(pkg.scripts, 'ci:local'), 'pnpm check:dead-code'];
    const uncovered = required.filter((leaf) => !coveredByCi(leaf, runs, pkg.scripts));
    expect(
      uncovered,
      'a local check with no CI step passes a pull request that fails it. Add the step to ci.yml',
    ).toEqual([]);
  });
});

describe('biome treats warnings as failures', () => {
  it(
    'fails pnpm check and the CI biome step on a warn-level finding',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'biome-warn-'));
      try {
        const {
          vcs: _vcs,
          formatter: _formatter,
          plugins: _plugins,
          ...rest
        } = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
        writeFileSync(
          join(dir, 'biome.json'),
          JSON.stringify({ ...rest, formatter: { enabled: false } }),
        );
        writeFileSync(join(dir, 'warn.ts'), WARN_ONLY_SOURCE);
        const control = spawnSync(BIOME_BIN, ['check', '.'], { cwd: dir, encoding: 'utf8' });
        expect(
          control.status,
          `the fixture must only warn\n${control.stdout}${control.stderr}`,
        ).toBe(0);
        const ciStep = steps().find((s) => s.run?.includes('biome ci'))?.run ?? '';
        for (const script of [pkg.scripts.check ?? '', ciStep]) {
          const args = script
            .replace(/^(pnpm )?biome /, '')
            .split(' ')
            .filter(Boolean);
          const run = spawnSync(BIOME_BIN, args, { cwd: dir, encoding: 'utf8' });
          expect(run.status, `${script}\n${run.stdout}${run.stderr}`).not.toBe(0);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  function steps() {
    return workflow.jobs['quality-fast']?.steps ?? [];
  }
});

describe('prepare hook install', () => {
  it('no longer swallows a failed install in package.json', () => {
    expect(pkg.scripts.prepare).not.toContain('|| true');
  });

  it('fails when the local hook install fails', () => {
    expect(prepareHooks({ env: {}, install: () => 1 })).toBe(1);
  });

  it('succeeds when the local hook install succeeds', () => {
    expect(prepareHooks({ env: {}, install: () => 0 })).toBe(0);
  });

  it.each([{ CI: 'true' }, { VERCEL: '1' }, { NODE_ENV: 'production' }])(
    'skips the install on %o',
    (env) => {
      let called = false;
      const code = prepareHooks({
        env,
        install: () => {
          called = true;
          return 1;
        },
      });
      expect(called).toBe(false);
      expect(code).toBe(0);
    },
  );
});
