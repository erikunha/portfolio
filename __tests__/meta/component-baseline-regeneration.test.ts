import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  componentBaselineGaps,
  trackedComponentBaselineGaps,
} from '../helpers/component-baseline-inventory';

const spec = 'tests/e2e/layout/design-system-components.spec.ts';
const snapshotDir = `${spec}-snapshots`;
const firstCapture = 'first-linux-fixture';
const darwin = `${snapshotDir}/${firstCapture}-chromium-darwin.png`;
const linux = `${snapshotDir}/${firstCapture}-chromium-linux.png`;
const missingLinux = { missing: [linux], stray: [] };
const completeInventory = { missing: [], stray: [] };
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const unit = { CI: 'true', GITHUB_ACTIONS: 'true', GITHUB_JOB: 'unit' };
const producer = {
  ...unit,
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  E2E_UPDATE_VISUAL_BASELINES: 'true',
};

interface Step {
  env?: Record<string, string>;
  if?: string;
  run?: string;
  uses?: string;
  with?: { name?: string; path?: string };
}

interface Job {
  env?: Record<string, string>;
  needs?: string[];
  steps: Step[];
}

const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  env?: Record<string, string>;
  jobs: Record<string, Job>;
};

describe('design-system baseline regeneration', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('requires the tracked Linux twin on every ordinary hosted run', () => {
    const existingStems = Array.from({ length: 9 }, (_, index) => `existing-capture-${index + 1}`);
    const existingFiles = existingStems.flatMap((stem) => [
      `${snapshotDir}/${stem}-chromium-darwin.png`,
      `${snapshotDir}/${stem}-chromium-linux.png`,
    ]);
    const stems = [...existingStems, firstCapture];
    const files = [...existingFiles, darwin];
    const existingLinux = `${snapshotDir}/existing-capture-1-chromium-linux.png`;
    for (const env of [
      { ...unit, GITHUB_EVENT_NAME: 'pull_request' },
      { ...unit, GITHUB_EVENT_NAME: 'push' },
      { ...producer, E2E_UPDATE_VISUAL_BASELINES: 'false' },
      { ...producer, E2E_UPDATE_VISUAL_BASELINES: undefined },
    ]) {
      expect(componentBaselineGaps(spec, stems, files, env)).toEqual(missingLinux);
      expect(componentBaselineGaps(spec, stems, [...files, linux], env)).toEqual(completeInventory);
      expect(
        componentBaselineGaps(
          spec,
          stems,
          files.filter((file) => file !== existingLinux),
          env,
        ),
      ).toEqual({ missing: [existingLinux, linux], stray: [] });
    }
  });

  it('keeps ordinary hosted inventories strict for unknown inputs', () => {
    for (const [label, override] of Object.entries({
      'pull request with true input': { GITHUB_EVENT_NAME: 'pull_request' },
      'missing event': { GITHUB_EVENT_NAME: undefined },
      'unknown input': { E2E_UPDATE_VISUAL_BASELINES: '1' },
      'wrong input case': { E2E_UPDATE_VISUAL_BASELINES: 'TRUE' },
      'padded input': { E2E_UPDATE_VISUAL_BASELINES: 'true ' },
      'wrong job': { GITHUB_JOB: 'unit-coverage' },
      'missing job': { GITHUB_JOB: undefined },
      'malformed Actions marker': { GITHUB_ACTIONS: '1' },
      'false Actions marker': { GITHUB_ACTIONS: 'false' },
      'wrong Actions marker case': { GITHUB_ACTIONS: 'TRUE' },
      'padded Actions marker': { GITHUB_ACTIONS: 'true ' },
    })) {
      expect(
        componentBaselineGaps(spec, [firstCapture], [darwin], { ...producer, ...override }),
        label,
      ).toEqual(missingLinux);
    }
  });

  it('admits the first Linux capture only during preparation and manual regeneration', () => {
    const stray = `${snapshotDir}/removed-capture-chromium-linux.png`;
    const preparationEnvironments = {
      local: {},
      'local with CI=true': { CI: 'true' },
      'empty Actions marker': { GITHUB_ACTIONS: '' },
      producer,
    };
    const missingByEnvironment = Object.fromEntries(
      Object.entries(preparationEnvironments).map(([label, env]) => [
        label,
        componentBaselineGaps(spec, [firstCapture], [darwin], env).missing,
      ]),
    );
    expect(missingByEnvironment).toEqual({
      local: [],
      'local with CI=true': [],
      'empty Actions marker': [],
      producer: [],
    });
    for (const [label, env] of Object.entries(preparationEnvironments)) {
      expect(componentBaselineGaps(spec, [firstCapture], [linux], env), label).toEqual({
        missing: [darwin],
        stray: [],
      });
      expect(
        componentBaselineGaps(spec, [firstCapture], [darwin, linux, stray], env),
        label,
      ).toEqual({ missing: [], stray: [stray] });
    }
  });

  it('requires a tracked Linux twin after generation', () => {
    const root = mkdtempSync(join(tmpdir(), 'component-baseline-regeneration-'));
    const env = { ...unit, GITHUB_EVENT_NAME: 'pull_request' };
    try {
      execFileSync('git', ['init', '--quiet'], { cwd: root });
      mkdirSync(join(root, dirname(darwin)), { recursive: true });
      writeFileSync(join(root, darwin), 'Darwin fixture');
      execFileSync('git', ['add', '--', darwin], { cwd: root });
      expect(trackedComponentBaselineGaps(spec, [firstCapture], env, root)).toEqual(missingLinux);

      writeFileSync(join(root, linux), 'simulated downloaded Linux fixture');
      expect(trackedComponentBaselineGaps(spec, [firstCapture], env, root)).toEqual(missingLinux);

      execFileSync('git', ['add', '--', linux], { cwd: root });
      expect(trackedComponentBaselineGaps(spec, [firstCapture], env, root)).toEqual(
        completeInventory,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  it('passes the regeneration input to the hosted unit step', () => {
    const { unit: unitJob } = workflow.jobs;
    const variable = 'E2E_UPDATE_VISUAL_BASELINES';
    expect(workflow.jobs['ci-gate']?.needs).toEqual(expect.arrayContaining(['unit', 'build']));
    expect(workflow.env?.[variable]).toBeUndefined();
    expect(unitJob?.env?.[variable]).toBeUndefined();
    expect(unitJob?.steps.filter((step) => step.env?.[variable] !== undefined)).toEqual([
      expect.objectContaining({
        run: 'pnpm test:coverage',
        env: expect.objectContaining({
          [variable]: expect.stringMatching(/^\$\{\{\s*inputs\.update_visual_baselines\s*\}\}$/),
        }),
      }),
    ]);
  });

  it('uploads the desktop component PNGs from the regeneration job', () => {
    const visual = workflow.jobs['e2e-visual-chromium'];
    const artifact = visual?.steps.find(
      (step) => step.with?.name === 'ds-components-baselines-chromium',
    );
    const update = visual?.steps.find((step) => step.run?.includes('--update-snapshots=all'));
    const compare = visual?.steps.find(
      (step) => step.if === "inputs.update_visual_baselines != 'true'",
    );
    expect(visual?.needs).toContain('build');
    expect(update?.if).toBe("inputs.update_visual_baselines == 'true'");
    expect(update?.run).toContain(spec);
    expect(compare?.run).toContain(spec);
    expect(compare?.run).not.toContain('--update-snapshots');
    expect(artifact?.if).toBe(
      "inputs.update_visual_baselines == 'true' && matrix.project == 'chromium'",
    );
    expect(artifact?.uses).toMatch(/^actions\/upload-artifact@/);

    const path = artifact?.with?.path ?? '';
    expect(matchesGlob(linux, path)).toBe(true);
    expect(matchesGlob(`${snapshotDir}/badge-variants-chromium-linux.png`, path)).toBe(true);
    expect(matchesGlob(darwin, path)).toBe(false);
    expect(matchesGlob(`${snapshotDir}/${firstCapture}-chromium-mobile-linux.png`, path)).toBe(
      false,
    );
  });
});
