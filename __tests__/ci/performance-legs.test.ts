import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const NODE_EVAL_OPEN = "node -e '";
const MAIN_REF = 'refs/heads/main';
const REPOSITORY = 'owner/portfolio';
const BUILD_ARTIFACT = 'next-build';
const AGGREGATOR = 'performance';
const DESKTOP_LEG = 'performance-desktop';
const MOBILE_LEG = 'performance-mobile';
const LEGS = [DESKTOP_LEG, MOBILE_LEG];
const GATE = 'ci-gate';
const LIGHTHOUSE_DESKTOP = 'pnpm lhci';
const LIGHTHOUSE_MOBILE = 'pnpm lhci:mobile';
const AXE = 'pnpm playwright test tests/a11y';
const LAB_INP = 'pnpm playwright test tests/inp';
const PROFILE_COMMANDS = [LIGHTHOUSE_DESKTOP, LIGHTHOUSE_MOBILE, AXE, LAB_INP];
const UPLOAD_ACTION = 'actions/upload-artifact@';
// biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression the workflow file spells literally, not a JS template.
const PART_INDEX = '${{ strategy.job-index }}';
const ONLY_ON_FAILURE = 'failure()';
const LIGHTHOUSE_RUNS = '.lighthouseci/';
const KEPT_DAYS = 7;
const DOWNLOAD_ACTION = 'actions/download-artifact@';
const SETUP_ACTION = './.github/actions/setup';
const SERVER_STEP = 'Start preview server';
const PART_VARIABLE = 'matrix.shard';
const ONCE_COMMANDS = [AXE, LAB_INP];

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  with?: Record<string, string | number | boolean>;
  env?: Record<string, string>;
  'continue-on-error'?: boolean;
  if?: string;
}

interface Job {
  strategy?: { 'fail-fast'?: boolean; matrix?: { shard?: string[] } };
  if?: string;
  needs?: string[] | string;
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  env?: Record<string, string>;
  'runs-on'?: string;
  'timeout-minutes'?: number;
  steps?: Step[];
}

interface Workflow {
  jobs: Record<string, Job>;
}

// behavioral-test-allow: the artifact under test IS ci.yml; the topology of its jobs has no runtime surface in this repository.
const load = (): Workflow =>
  parse(readFileSync(join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8')) as Workflow;

const workflow = load();

const stepsOf = (job: Job | undefined): Step[] => job?.steps ?? [];
const runsOf = (job: Job | undefined): string[] =>
  stepsOf(job).flatMap((step) => (step.run === undefined ? [] : [step.run.trim()]));
const needsOf = (job: Job | undefined): string[] => [job?.needs ?? []].flat();

function owners(wf: Workflow, command: string): string[] {
  return Object.entries(wf.jobs).flatMap(([id, job]) =>
    runsOf(job).some((run) => run === command) ? [id] : [],
  );
}

const REUSE_GUARD =
  /^(matrix\.shard == '[^']+') && !fromJSON\(needs\.detect-changes\.outputs\.reused \|\| '\{\}'\)\.(?:axe|inp)$/;

const partCondition = (job: Job, command: string): string | undefined =>
  stepsOf(job)
    .find((step) => step.run?.trim() === command)
    ?.if?.replace(REUSE_GUARD, '$1');

function topologyViolations(wf: Workflow): string[] {
  const violations: string[] = [];
  const legs = LEGS.map((id) => wf.jobs[id]);
  if (legs.some((leg) => leg === undefined)) return ['a performance leg is missing from ci.yml'];
  const desktop = wf.jobs[DESKTOP_LEG] as Job;
  const mobile = wf.jobs[MOBILE_LEG] as Job;
  const expected: [string, string[]][] = [
    [LIGHTHOUSE_DESKTOP, [DESKTOP_LEG]],
    [LIGHTHOUSE_MOBILE, [MOBILE_LEG]],
    [AXE, [MOBILE_LEG]],
    [LAB_INP, [MOBILE_LEG]],
  ];
  for (const [command, jobs] of expected) {
    const have = owners(wf, command);
    if (have.join() !== jobs.join()) {
      violations.push(`${command} runs in [${have.join(', ')}], expected [${jobs.join(', ')}]`);
    }
  }
  const mobileRuns = runsOf(mobile);
  if (mobileRuns.indexOf(LIGHTHOUSE_MOBILE) > mobileRuns.indexOf(AXE)) {
    violations.push('the mobile leg runs axe before Lighthouse mobile');
  }
  if (mobileRuns.indexOf(LAB_INP) < mobileRuns.indexOf(LIGHTHOUSE_MOBILE)) {
    violations.push('the mobile leg runs the lab INP guard before Lighthouse mobile');
  }
  for (const id of LEGS) {
    const job = wf.jobs[id] as Job;
    const softFailing = stepsOf(job).filter((step) => step['continue-on-error'] === true);
    if (softFailing.length > 0) violations.push(`${id} has a step that cannot fail the job`);
    for (const upload of stepsOf(job).filter((step) => step.uses?.startsWith(UPLOAD_ACTION))) {
      const name = String(upload.with?.name ?? '');
      if (!name.includes(id) || !name.includes(PART_INDEX)) {
        violations.push(`${id} uploads an artifact whose name another leg or part could take`);
      }
      if (!upload.if?.startsWith(ONLY_ON_FAILURE)) {
        violations.push(`${id} uploads an artifact on a run that did not fail`);
      }
    }
    const download = stepsOf(job).find((step) => step.uses?.startsWith(DOWNLOAD_ACTION));
    if (download?.with?.name !== BUILD_ARTIFACT) {
      violations.push(`${id} does not download the ${BUILD_ARTIFACT} artifact`);
    }
    const permissions = Object.entries(job.permissions ?? {}).sort();
    const least = [['contents', 'read']];
    if (JSON.stringify(permissions) !== JSON.stringify(least)) {
      violations.push(`${id} permissions are not exactly contents read`);
    }
  }
  const sameRunner = desktop['runs-on'] === mobile['runs-on'];
  if (!sameRunner) violations.push('the legs run on different runner images');
  const sameUses = (job: Job) =>
    JSON.stringify(stepsOf(job).flatMap((step) => (step.uses === undefined ? [] : [step.uses])));
  const preparation = (job: Job) =>
    sameUses({ steps: stepsOf(job).filter((step) => step.uses?.startsWith(DOWNLOAD_ACTION)) });
  if (preparation(desktop) !== preparation(mobile)) {
    violations.push('the legs download the build with different actions');
  }
  const groups = LEGS.map((id) => wf.jobs[id]?.concurrency?.group ?? '');
  if (groups.some((group) => group === '') || new Set(groups).size !== LEGS.length) {
    violations.push('the legs share a concurrency group, so one would cancel the other');
  }
  for (const id of LEGS) {
    const job = wf.jobs[id] as Job;
    if (!job.concurrency?.group.includes(PART_VARIABLE)) {
      violations.push(`${id} parts share a concurrency group, so one would cancel the other`);
    }
    if (job.strategy?.['fail-fast'] !== false) {
      violations.push(`${id} stops one part when the other fails`);
    }
  }
  const parts = mobile.strategy?.matrix?.shard ?? [];
  for (const command of ONCE_COMMANDS) {
    const condition = partCondition(mobile, command);
    const running = parts.filter((part) => condition === `matrix.shard == '${part}'`);
    if (running.length !== 1) violations.push(`${command} does not run in exactly one part`);
  }
  const conditions = ONCE_COMMANDS.map((command) => partCondition(mobile, command));
  if (new Set(conditions).size !== ONCE_COMMANDS.length) {
    violations.push('axe and the lab INP guard run in the same part, which unbalances the parts');
  }
  const server = (job: Job) => stepsOf(job).find((step) => step.name === SERVER_STEP);
  if (JSON.stringify(server(desktop)?.env) !== JSON.stringify(server(mobile)?.env)) {
    violations.push('the legs start the server with different environments');
  }
  const aggregator = wf.jobs[AGGREGATOR];
  for (const id of LEGS) {
    if (!needsOf(aggregator).includes(id)) violations.push(`${AGGREGATOR} does not need ${id}`);
  }
  return violations;
}

const clone = (): Workflow => structuredClone(workflow);

function aggregatorScript(wf: Workflow): string {
  const run = stepsOf(wf.jobs[AGGREGATOR]).find((step) => step.run !== undefined)?.run ?? '';
  const body = run.slice(run.indexOf(NODE_EVAL_OPEN) + NODE_EVAL_OPEN.length);
  return body.slice(0, body.lastIndexOf("'"));
}

function runScript(
  script: string,
  env: Record<string, string>,
): { status: number; stderr: string } {
  const out = spawnSync(process.execPath, ['-e', script], {
    env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env },
    encoding: 'utf8',
  });
  return { status: out.status ?? -1, stderr: out.stderr };
}

type Results = Record<string, string>;

function aggregate(wf: Workflow, results: Results): { status: number; stderr: string } {
  const needs = Object.fromEntries(
    Object.entries(results).map(([id, result]) => [id, { result, outputs: {} }]),
  );
  return runScript(aggregatorScript(wf), { NEEDS_JSON: JSON.stringify(needs) });
}

function gateScript(wf: Workflow): string {
  const run = stepsOf(wf.jobs[GATE])[0]?.run ?? '';
  const body = run.slice(run.indexOf(NODE_EVAL_OPEN) + NODE_EVAL_OPEN.length);
  return body.slice(0, body.lastIndexOf("'"));
}

function gate(wf: Workflow, results: Results): { status: number; stderr: string } {
  const needs = Object.fromEntries(
    Object.entries(results).map(([id, result]) => [
      id,
      {
        result,
        outputs: id === 'detect-changes' ? { app: 'true', ui: 'true', contact: 'true' } : {},
      },
    ]),
  );
  return runScript(gateScript(wf), {
    NEEDS_JSON: JSON.stringify(needs),
    EVENT_NAME: 'push',
    GIT_REF: MAIN_REF,
    REPOSITORY,
  });
}

const gateNeeds = needsOf(workflow.jobs[GATE]);
const ALL_GREEN: Results = Object.fromEntries(gateNeeds.map((id) => [id, 'success']));

function resultsWhenFailing(wf: Workflow, command: string): Results {
  const failing = owners(wf, command);
  return { ...ALL_GREEN, ...Object.fromEntries(failing.map((id) => [id, 'failure'])) };
}

describe('the performance job is two legs and an aggregator', () => {
  it('has one job per leg and keeps the performance identifier as the aggregator', () => {
    for (const id of [AGGREGATOR, ...LEGS]) expect(workflow.jobs[id], id).toBeDefined();
    expect(needsOf(workflow.jobs[AGGREGATOR])).toEqual(expect.arrayContaining(LEGS));
  });

  it('runs each profile command in exactly one leg, mobile Lighthouse before axe and the lab INP guard', () => {
    expect(PROFILE_COMMANDS.length).toBe(4);
    for (const command of PROFILE_COMMANDS)
      expect(owners(workflow, command), command).toHaveLength(1);
    expect(owners(workflow, LIGHTHOUSE_DESKTOP)).toEqual([DESKTOP_LEG]);
    expect(owners(workflow, LIGHTHOUSE_MOBILE)).toEqual([MOBILE_LEG]);
    expect(owners(workflow, AXE)).toEqual([MOBILE_LEG]);
    expect(owners(workflow, LAB_INP)).toEqual([MOBILE_LEG]);
    const mobileRuns = runsOf(workflow.jobs[MOBILE_LEG]);
    expect(mobileRuns.indexOf(LIGHTHOUSE_MOBILE)).toBeGreaterThan(-1);
    expect(mobileRuns.indexOf(AXE)).toBeGreaterThan(mobileRuns.indexOf(LIGHTHOUSE_MOBILE));
    expect(mobileRuns.indexOf(LAB_INP)).toBeGreaterThan(mobileRuns.indexOf(LIGHTHOUSE_MOBILE));
  });

  it.each(LEGS)('%s keeps every Lighthouse run of a failed measurement for a week', (leg) => {
    const steps = stepsOf(workflow.jobs[leg]);
    const lighthouse = steps.find((step) => step.run?.startsWith(LIGHTHOUSE_DESKTOP));
    const keep = steps.find((step) => step.with?.path === LIGHTHOUSE_RUNS);

    expect(lighthouse?.id).toBe('lighthouse');
    expect(keep?.uses?.startsWith(UPLOAD_ACTION)).toBe(true);
    expect(keep?.if).toBe(`${ONLY_ON_FAILURE} && steps.lighthouse.outcome == 'failure'`);
    expect(keep?.with).toMatchObject({
      path: LIGHTHOUSE_RUNS,
      'include-hidden-files': true,
      'if-no-files-found': 'error',
      'retention-days': KEPT_DAYS,
    });
  });

  it('gives the legs the same revision, runner, build artifact, setup and server environment', () => {
    expect(topologyViolations(workflow)).toEqual([]);
    const [desktop, mobile] = LEGS.map((id) => workflow.jobs[id] as Job);
    for (const job of [desktop, mobile]) {
      expect(stepsOf(job).some((step) => step.uses === SETUP_ACTION)).toBe(true);
      expect(needsOf(job).sort()).toEqual(['build', 'detect-changes']);
    }
    expect(desktop?.['runs-on']).toBe(mobile?.['runs-on']);
  });

  it('installs the Playwright browser only in the leg that runs axe', () => {
    const installs = (id: string) =>
      runsOf(workflow.jobs[id]).filter((run) => run.includes('install-playwright-browsers'));
    expect(installs(MOBILE_LEG)).toHaveLength(1);
    expect(installs(DESKTOP_LEG)).toEqual([]);
  });

  it('gives the aggregator no checkout, no write scope and no skippable gap', () => {
    const aggregator = workflow.jobs[AGGREGATOR] as Job;
    expect(stepsOf(aggregator).some((step) => step.uses !== undefined)).toBe(false);
    expect(Object.values(aggregator.permissions ?? {}).filter((level) => level !== 'none')).toEqual(
      [],
    );
    expect(aggregator.if).toMatch(/always\(\)/);
  });

  it('gives the aggregator an empty permissions map, so its token holds no scope at all', () => {
    const aggregator = workflow.jobs[AGGREGATOR] as Job;
    expect(aggregator.permissions).toEqual({});
  });

  describe('negative controls', () => {
    it('flags a profile command that moved to the wrong leg', () => {
      const wf = clone();
      const desktop = wf.jobs[DESKTOP_LEG] as Job;
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.steps = [
        ...stepsOf(mobile),
        ...stepsOf(desktop).filter((s) => s.run === LIGHTHOUSE_DESKTOP),
      ];
      expect(topologyViolations(wf).join('\n')).toContain(LIGHTHOUSE_DESKTOP);
    });

    it('flags a profile command that no leg runs', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.steps = stepsOf(mobile).filter((step) => step.run?.trim() !== AXE);
      expect(topologyViolations(wf).join('\n')).toContain(AXE);
    });

    it('flags axe before Lighthouse mobile', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.steps = [...stepsOf(mobile)].reverse();
      expect(topologyViolations(wf).join('\n')).toContain('axe before');
    });

    it('flags the lab INP guard when no leg runs it', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.steps = stepsOf(mobile).filter((step) => step.run?.trim() !== LAB_INP);
      expect(topologyViolations(wf).join('\n')).toContain(LAB_INP);
    });

    it('flags the lab INP guard when it cannot fail its leg', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      for (const step of stepsOf(mobile))
        if (step.run?.trim() === LAB_INP) step['continue-on-error'] = true;
      expect(topologyViolations(wf).join('\n')).toContain('cannot fail');
    });

    it('flags a step that cannot fail its leg', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      for (const step of stepsOf(mobile))
        if (step.run?.trim() === AXE) step['continue-on-error'] = true;
      expect(topologyViolations(wf).join('\n')).toContain('cannot fail');
    });

    it.each([
      ['a name without the leg', `report-${PART_INDEX}`, 'failure()', 'another leg or part'],
      ['a name without the part', `report-${MOBILE_LEG}`, 'failure()', 'another leg or part'],
      ['a run that passed', `${MOBILE_LEG}-${PART_INDEX}`, 'always()', 'did not fail'],
    ])('flags a leg that uploads under %s', (_label, name, when, violation) => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.steps = [...stepsOf(mobile), { uses: `${UPLOAD_ACTION}v7`, if: when, with: { name } }];
      expect(topologyViolations(wf).join('\n')).toContain(violation);
    });

    it('flags legs that share a concurrency group', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      mobile.concurrency = structuredClone(
        (wf.jobs[DESKTOP_LEG] as Job).concurrency as NonNullable<Job['concurrency']>,
      );
      expect(topologyViolations(wf).join('\n')).toContain('concurrency group');
    });

    it('flags a leg with a broader token', () => {
      const wf = clone();
      const desktop = wf.jobs[DESKTOP_LEG] as Job;
      desktop.permissions = { ...desktop.permissions, 'pull-requests': 'write' };
      expect(topologyViolations(wf).join('\n')).toContain('permissions');
    });

    it('flags parts of one leg that share a concurrency group', () => {
      const wf = clone();
      const desktop = wf.jobs[DESKTOP_LEG] as Job;
      desktop.concurrency = { group: 'perf-desktop', 'cancel-in-progress': true };
      expect(topologyViolations(wf).join('\n')).toContain('parts share a concurrency group');
    });

    it('flags a leg whose parts fail fast', () => {
      const wf = clone();
      const desktop = wf.jobs[DESKTOP_LEG] as Job;
      desktop.strategy = { ...desktop.strategy, 'fail-fast': true };
      expect(topologyViolations(wf).join('\n')).toContain('stops one part');
    });

    it.each(['', "matrix.shard == '3/2'"])('flags a scan conditioned on %s', (condition) => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      for (const step of stepsOf(mobile)) if (step.run?.trim() === AXE) step.if = condition;
      expect(topologyViolations(wf).join('\n')).toContain('exactly one part');
    });

    it('flags axe and the lab INP guard when one part runs both', () => {
      const wf = clone();
      const mobile = wf.jobs[MOBILE_LEG] as Job;
      const scan = stepsOf(mobile).find((step) => step.run?.trim() === AXE);
      const scanCondition = scan?.if ?? '';
      expect(scanCondition).not.toBe('');
      for (const step of stepsOf(mobile)) if (step.run?.trim() === LAB_INP) step.if = scanCondition;
      expect(topologyViolations(wf).join('\n')).toContain('same part');
    });

    it('flags an aggregator that does not need a leg', () => {
      const wf = clone();
      const aggregator = wf.jobs[AGGREGATOR] as Job;
      aggregator.needs = needsOf(aggregator).filter((id) => id !== MOBILE_LEG);
      expect(topologyViolations(wf).join('\n')).toContain(`does not need ${MOBILE_LEG}`);
    });
  });
});

describe.concurrent('the performance aggregator verdict', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const greenLegs: Results = { [DESKTOP_LEG]: 'success', [MOBILE_LEG]: 'success' };

  it('passes when both legs succeeded', () => {
    expect(aggregate(workflow, greenLegs).status).toBe(0);
  });

  it.each(
    LEGS.flatMap((leg) =>
      ['failure', 'cancelled', 'skipped', 'timed_out'].map((result) => [leg, result] as const),
    ),
  )('blocks when %s is %s although the other leg succeeded, and names it', (leg, result) => {
    const run = aggregate(workflow, { ...greenLegs, [leg]: result });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(leg);
  });

  it.each(LEGS)('blocks when %s is absent from needs, and names it', (leg) => {
    const { [leg]: _absent, ...rest } = greenLegs;
    const run = aggregate(workflow, rest);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(leg);
  });

  it('does not let a green desktop leg mask a red mobile leg or the reverse', () => {
    expect(aggregate(workflow, { [DESKTOP_LEG]: 'success', [MOBILE_LEG]: 'failure' }).status).toBe(
      1,
    );
    expect(aggregate(workflow, { [DESKTOP_LEG]: 'failure', [MOBILE_LEG]: 'success' }).status).toBe(
      1,
    );
    const both = aggregate(workflow, { [DESKTOP_LEG]: 'failure', [MOBILE_LEG]: 'failure' });
    expect(both.stderr).toContain(DESKTOP_LEG);
    expect(both.stderr).toContain(MOBILE_LEG);
  });
});

describe.concurrent('a profile that fails reaches the ci-gate verdict', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('passes the push to main when every job succeeded', () => {
    expect(gateNeeds).toEqual(expect.arrayContaining([AGGREGATOR, ...LEGS]));
    expect(gate(workflow, ALL_GREEN).status).toBe(0);
  });

  it.each([
    ['desktop Lighthouse', LIGHTHOUSE_DESKTOP, DESKTOP_LEG],
    ['mobile Lighthouse', LIGHTHOUSE_MOBILE, MOBILE_LEG],
    ['axe', AXE, MOBILE_LEG],
    ['the lab INP guard', LAB_INP, MOBILE_LEG],
  ])('blocks the push when %s fails, naming the leg that runs it', (_name, command, leg) => {
    const results = resultsWhenFailing(workflow, command);
    expect(results[leg]).toBe('failure');
    const run = gate(workflow, results);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(`${leg} is failure`);
  });

  it.each(LEGS)('blocks the push when only %s is missing from needs', (leg) => {
    const { [leg]: _absent, ...rest } = ALL_GREEN;
    const run = gate(workflow, rest);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(leg);
  });

  it.each(LEGS)('blocks the push when only %s is skipped', (leg) => {
    const run = gate(workflow, { ...ALL_GREEN, [leg]: 'skipped' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(`${leg} is skipped, and this run requires it to succeed`);
  });

  it('blocks the push when the aggregator is the only job not green', () => {
    const run = gate(workflow, { ...ALL_GREEN, [AGGREGATOR]: 'failure' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(AGGREGATOR);
  });
});
