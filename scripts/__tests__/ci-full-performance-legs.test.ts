import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NOT_RUN, STAGES, type Stage, type StageContext } from '../ci/ci-full-stages';
import { parseWorkflow, workflowEnvFor } from '../ci/ci-workflow';

const ROOT = process.cwd();
const PORT = 4321;
const EXPECTED_URLS_PER_PROFILE = 26;
const TOKEN_VARIABLE = 'LHCI_GITHUB_TOKEN';
const SUFFIX_VARIABLE = 'LHCI_GITHUB_STATUS_CONTEXT_SUFFIX';
const FILESYSTEM_TARGET = 'filesystem';
const AGGREGATOR = 'performance';

const ci = parseWorkflow(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'));

const STAGE_LEGS: [string, string][] = [
  ['lhci-desktop', 'performance-desktop'],
  ['lhci-mobile', 'performance-mobile'],
  ['a11y', 'performance-mobile'],
];

const stage = (id: string): Stage => {
  const found = STAGES.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no stage ${id}`);
  return found;
};

const legRunning = (command: string): string[] =>
  Object.values(ci.jobs)
    .filter((job) => job.steps.some((step) => step.run?.trim() === command))
    .map((job) => job.id);

const workDirs: string[] = [];

afterEach(() => {
  for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function context(): StageContext {
  const workDir = mkdtempSync(join(tmpdir(), 'ci-full-performance-'));
  workDirs.push(workDir);
  return {
    root: ROOT,
    base: 'origin/main',
    port: PORT,
    origin: `http://localhost:${PORT}`,
    workDir,
  };
}

describe('the local mirror of the performance legs', () => {
  it.each(STAGE_LEGS)('names the leg that runs the command of stage %s', (id, leg) => {
    const candidate = stage(id);
    expect(candidate.jobs).toEqual([leg]);
    expect(legRunning(candidate.mirrors[0] ?? '')).toEqual([leg]);
  });

  it('runs the aggregator as a declared not-run, so no ci.yml job is left unjudged', () => {
    const declared = NOT_RUN.find((entry) => entry.job === AGGREGATOR);
    expect(declared?.reason.length ?? 0).toBeGreaterThan(10);
    expect(STAGES.flatMap((candidate) => candidate.jobs)).not.toContain(AGGREGATOR);
  });

  it('serves each Lighthouse stage with a server of its own', () => {
    const lighthouse = STAGES.filter((candidate) => candidate.id.startsWith('lhci-'));
    expect(lighthouse.map((candidate) => candidate.id)).toEqual(['lhci-desktop', 'lhci-mobile']);
    for (const candidate of lighthouse) expect(candidate.server).toBe(true);
  });

  it('writes one derived config per profile with no upload and a report directory of its own', () => {
    const ctx = context();
    const outputs: string[] = [];
    const profiles: [string, string][] = [
      ['lhci-desktop', 'lighthouserc.json'],
      ['lhci-mobile', 'lighthouserc.mobile.json'],
    ];
    for (const [id, file] of profiles) {
      const candidate = stage(id);
      candidate.prepare?.(ctx);
      const derived = JSON.parse(readFileSync(join(ctx.workDir, file), 'utf8'));
      expect(derived.ci.collect.url).toHaveLength(EXPECTED_URLS_PER_PROFILE);
      expect(
        derived.ci.collect.url.filter((url: string) => !url.startsWith(`http://localhost:${PORT}`)),
      ).toEqual([]);
      expect(derived.ci.upload.target).toBe(FILESYSTEM_TARGET);
      expect(derived.ci.upload.outputDir.startsWith(ctx.workDir)).toBe(true);
      outputs.push(derived.ci.upload.outputDir);
    }
    expect(new Set(outputs).size).toBe(2);
  });

  it('hands a Lighthouse stage the literals of its leg and none of its credentials', () => {
    for (const [id, leg] of STAGE_LEGS) {
      const { env, notReproduced } = workflowEnvFor(ci, stage(id).jobs);
      expect(env[TOKEN_VARIABLE], `${id} must not carry the status token`).toBeUndefined();
      expect(notReproduced).toContain(`${leg}.${TOKEN_VARIABLE}`);
      expect(env[SUFFIX_VARIABLE]).toBe(ci.jobs[leg]?.env[SUFFIX_VARIABLE]);
    }
  });
});
