import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chainLeaves,
  coveredByCi,
  QUALITY_FAST_CI_ONLY_STEPS,
  UNMIRRORED_CI_STEPS,
} from '@/__tests__/helpers/ci-parity';
import config from '@/playwright.config';
import {
  commandText,
  DEFAULT_BASE,
  LINUX_GATE_COMPONENT_SPECS,
  LINUX_GATE_SPECS,
  LINUX_NOT_RUN,
  LINUX_PROJECTS,
  lighthouseConfig,
  linuxStages,
  NOT_RUN,
  SERVER,
  type SemgrepProbe,
  STAGES,
  type Stage,
  type StageContext,
  semgrepPlan,
  semgrepStage,
  semgrepWrapperScript,
  WORKERS,
} from '../ci/ci-full-stages';
import { parseWorkflow } from '../ci/ci-workflow';

const ROOT = process.cwd();
const LINUX_STAGES = linuxStages('gate');
const ci = parseWorkflow(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

const CTX: StageContext = {
  root: ROOT,
  base: 'origin/main',
  port: 4321,
  origin: 'http://localhost:4321',
  workDir: '/tmp/ci-full-test',
};

const MIRRORED_JOBS = [
  'quality-fast',
  'typecheck',
  'unit',
  'build',
  'performance-desktop',
  'performance-mobile',
  'e2e-functional',
  'e2e-visual-chromium',
  'gitleaks',
  'semgrep',
];
const ES_COMPONENTS_SUFFIX = '-components';
const MATRIX_PROJECT = /\$\{\{ matrix\.project \}\}/g;
const MATRIX_SHARD = / --shard=\$\{\{ matrix\.shard \|\| '1\/1' \}\}/;
const SECRET_REFERENCE = /\$\{\{\s*secrets\./;
const ids = STAGES.map((stage) => stage.id);
const stage = (id: string): Stage => {
  const found = STAGES.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no stage ${id}`);
  return found;
};

function ciRuns(jobId: string): { name: string; run: string }[] {
  return (ci.jobs[jobId]?.steps ?? []).flatMap((step) =>
    step.run === undefined ? [] : [{ name: step.name ?? step.run.trim(), run: step.run.trim() }],
  );
}

describe('stage order', () => {
  it('has unique ids and starts with the cheapest whole-repository check', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('ci-local');
  });

  it('builds before any stage that serves the build, and serves nothing before it', () => {
    const buildAt = ids.indexOf('build');
    expect(buildAt).toBeGreaterThan(-1);
    for (const candidate of STAGES) {
      if (candidate.server === true) expect(ids.indexOf(candidate.id)).toBeGreaterThan(buildAt);
    }
    expect(STAGES.slice(0, buildAt).some((candidate) => candidate.server === true)).toBe(false);
  });

  it('runs the bundle and route gates right after the build, before any browser', () => {
    const firstServer = STAGES.findIndex((candidate) => candidate.server === true);
    expect(ids.indexOf('bundle-check')).toBeGreaterThan(ids.indexOf('build'));
    expect(ids.indexOf('bundle-check')).toBeLessThan(firstServer);
    expect(ids.indexOf('route-js-check')).toBeLessThan(firstServer);
  });

  it('runs the verify chain once: ci:local already holds the no-dashes gate', () => {
    expect(chainLeaves(pkg.scripts, 'ci:local')).toContain('pnpm check:no-dashes');
    expect(ids).not.toContain('no-dashes');
  });
});

describe('every ci.yml job is run or declared not-run', () => {
  const jobIds = Object.keys(ci.jobs);
  const covered = new Set([
    ...STAGES.flatMap((candidate) => candidate.jobs),
    ...NOT_RUN.flatMap((entry) => (entry.job === undefined ? [] : [entry.job])),
  ]);

  it('leaves no ci.yml job without a stage or a reasoned not-run entry', () => {
    expect(
      jobIds.filter((id) => !covered.has(id)),
      'a job added to ci.yml must get a stage or a NOT_RUN entry in scripts/ci/ci-full-stages.ts',
    ).toEqual([]);
  });

  it('names no job that ci.yml no longer has', () => {
    expect([...covered].filter((id) => !jobIds.includes(id))).toEqual([]);
  });

  it('declares the aggregator and the paid eval as not-run, each with a reason', () => {
    const declared = new Map(NOT_RUN.map((entry) => [entry.id, entry]));
    for (const id of ['ci-gate', 'ai-eval', 'ask:eval']) {
      expect(declared.get(id)?.reason.length ?? 0, id).toBeGreaterThan(10);
    }
    expect(declared.get('ci-gate')?.job).toBe('ci-gate');
    expect(declared.get('ai-eval')?.job).toBeUndefined();
  });

  it('never gives a paid eval a stage', () => {
    const commands = STAGES.map((candidate) => commandText(candidate.command(CTX)));
    expect(commands.filter((text) => /ask:eval/.test(text))).toEqual([]);
  });

  it('points every not-run package script at a script that exists', () => {
    expect(pkg.scripts['ask:eval']).toBeDefined();
  });
});

describe('every ci.yml run step has a counterpart', () => {
  const steps = MIRRORED_JOBS.flatMap((job) => ciRuns(job).map((step) => ({ job, ...step })));
  const mirrors = new Set(STAGES.flatMap((candidate) => candidate.mirrors));
  const stageSteps = new Set(STAGES.flatMap((candidate) => candidate.steps));
  const leaves = chainLeaves(pkg.scripts, 'ci:local');

  const appliesTo = (run: string, project: string, functional: boolean): boolean => {
    const components = project.endsWith(ES_COMPONENTS_SUFFIX);
    if (!functional) return true;
    return run.includes('tests/e2e/') ? !components : components;
  };

  const ciLines = (candidate: Stage): readonly string[] =>
    candidate.mirrors.length > 1 ? candidate.mirrors.slice(1) : candidate.mirrors;

  const expandedE2e = (job: string): string[] => {
    const matrix = ci.jobs[job]?.matrixProjects ?? [];
    return ciRuns(job)
      .filter((step) => step.run.includes('matrix.project') && step.run.includes('playwright test'))
      .filter((step) => !step.run.includes('--update-snapshots'))
      .filter((step) => !step.run.includes('$SPECS'))
      .flatMap((step) =>
        matrix
          .filter((project) => appliesTo(step.run, project, job === 'e2e-functional'))
          .map((project) =>
            step.run.replace(MATRIX_SHARD, '').replace(MATRIX_PROJECT, project).trim(),
          ),
      );
  };

  it('finds the steps it checks', () => {
    expect(steps.length).toBeGreaterThan(25);
  });

  it('mirrors each run step by a stage, by the verify chain, or by a named exception', () => {
    const unmatched = steps
      .filter(({ run, name }) => {
        if (run.includes('matrix.project')) return false;
        if (mirrors.has(run) || stageSteps.has(name)) return false;
        if (UNMIRRORED_CI_STEPS.has(name)) return false;
        if (QUALITY_FAST_CI_ONLY_STEPS.has(name)) return false;
        return !leaves.some((leaf) => coveredByCi(leaf, [run], pkg.scripts));
      })
      .map(({ job, name }) => `${job}: ${name}`);
    expect(
      unmatched,
      'a CI step with no local counterpart passes locally and fails in CI. Give it a stage, or an UNMIRRORED_CI_STEPS entry with its reason',
    ).toEqual([]);
  });

  it('keeps no exception for a step that no longer exists', () => {
    const names = new Set(steps.map((step) => step.name));
    expect([...UNMIRRORED_CI_STEPS.keys()].filter((name) => !names.has(name))).toEqual([]);
  });

  it('runs every Playwright project of the functional matrix exactly as ci.yml does', () => {
    const expected = expandedE2e('e2e-functional');
    const matrix = ci.jobs['e2e-functional']?.matrixProjects ?? [];
    const pageProjects = matrix.filter((project) => !project.endsWith(ES_COMPONENTS_SUFFIX));
    expect(expected.length).toBe(matrix.length + pageProjects.length);
    const have = STAGES.flatMap(ciLines).filter(
      (text) => text.includes('--project=') && !text.includes('tests/visual/'),
    );
    expect([...expected].sort()).toEqual([...have].sort());
  });

  it('runs every project of the visual matrix exactly as ci.yml does', () => {
    const expected = expandedE2e('e2e-visual-chromium');
    const have = STAGES.flatMap((candidate) => candidate.mirrors).filter((text) =>
      text.includes('tests/visual/'),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect([...expected].sort()).toEqual([...have].sort());
  });

  it('runs every Playwright project of the config in some stage', () => {
    const run = new Set(
      STAGES.flatMap((candidate) => candidate.mirrors).flatMap((text) => {
        const project = /--project=(\S+)/.exec(text)?.[1];
        return project === undefined ? [] : [project];
      }),
    );
    const projects = (config.projects ?? []).map((project) => project.name ?? '');
    expect(projects.filter((name) => !run.has(name))).toEqual([]);
  });

  it('mirrors the per-job commands with the exact text', () => {
    for (const [job, name] of [
      ['build', 'Build'],
      ['build', 'Bundle size gate'],
      ['build', 'Per-route JS budget gate'],
      ['unit', 'Dependency vulnerability audit'],
      ['unit', 'Mutation runner canary (Stryker must kill mutants in a known file)'],
      ['performance-desktop', 'Lighthouse CI (desktop)'],
      ['performance-mobile', 'Lighthouse CI (mobile)'],
      ['performance-mobile', 'axe-core a11y scan'],
    ] as const) {
      const run = ciRuns(job).find((step) => step.name === name)?.run;
      expect(run, `${job}/${name}`).toBeDefined();
      expect(mirrors.has(run ?? ''), `${job}/${name}: ${run}`).toBe(true);
    }
  });
});

const FAKE_PNPM = [
  '#!/bin/sh',
  'printf "%s\\n" "$*" >> "$CALL_LOG"',
  'case " $* " in *" $FAIL_ON "*) exit 1 ;; esac',
].join('\n');
const FAKE_PNPM_MODE = 0o755;
const NEVER = 'no-argument-matches-this';
const SPLIT_TEST_TIMEOUT_MS = 30_000;
const TIMED = '--grep=@timing';
const UNTIMED = '--grep-invert=@timing';

function playwrightCalls(args: string[], failOn = NEVER): { status: number; calls: string[][] } {
  const dir = mkdtempSync(join(tmpdir(), 'ci-full-split-'));
  try {
    writeFileSync(join(dir, 'pnpm'), FAKE_PNPM, { mode: FAKE_PNPM_MODE });
    const log = join(dir, 'calls');
    const { status } = spawnSync('sh', args, {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        CALL_LOG: log,
        FAIL_ON: failOn,
      },
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split(' '));
    return { status: status ?? -1, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const pageStages = (candidates: readonly Stage[], prefix: string): Stage[] =>
  candidates.filter(
    (candidate) => candidate.id.startsWith(prefix) && !candidate.id.endsWith(ES_COMPONENTS_SUFFIX),
  );

describe('timed specs run alone in ci:full', { timeout: SPLIT_TEST_TIMEOUT_MS }, () => {
  const macPageStages = pageStages(STAGES, 'e2e-');
  const shellArgs = (candidate: Stage): string[] => {
    const command = candidate.command(CTX);
    expect(command.file, candidate.id).toBe('sh');
    return command.args;
  };
  const flags = (line: string): string[] => line.split(' ').slice(1).sort();

  it('runs each page project twice, the ci.yml steps in the ci.yml order', () => {
    expect(macPageStages).toHaveLength(4);
    for (const candidate of macPageStages) {
      const { status, calls } = playwrightCalls(shellArgs(candidate));
      const [, parallel = '', timed = ''] = candidate.mirrors;
      expect(status, candidate.id).toBe(0);
      expect(calls.map((call) => [...call].sort())).toEqual([
        [...flags(parallel), `--workers=${WORKERS}`].sort(),
        flags(timed),
      ]);
      expect(calls[0]).toContain(UNTIMED);
      expect(calls[1]).toEqual(expect.arrayContaining([TIMED, '--workers=1']));
    }
  });

  it.each([UNTIMED, TIMED])('runs both and fails the stage when the %s run fails', (failing) => {
    const [candidate] = macPageStages;
    const { status, calls } = playwrightCalls(shellArgs(candidate as Stage), failing);
    expect(calls).toHaveLength(2);
    expect(status).not.toBe(0);
  });

  it.each(['gate', 'all'] as const)(
    'splits every linux page stage the same way inside its container in the %s scope',
    (scope) => {
      const linux = pageStages(linuxStages(scope, 1), 'linux-e2e-');
      expect(linux.length).toBeGreaterThan(0);
      for (const candidate of linux) {
        const { args } = candidate.command(CTX);
        const script = args.indexOf('-c') + 1;
        const tail = args[script]?.slice(args[script]?.indexOf('{ status=0')) ?? '';
        const { calls } = playwrightCalls(['-c', tail, ...args.slice(script + 1)]);
        const [parallel = [], timed = []] = calls;
        const id = candidate.id;
        expect(calls, id).toHaveLength(2);
        expect(parallel, id).toContain(UNTIMED);
        expect(timed, id).toContain(TIMED);
        expect(timed.filter((arg) => arg.startsWith('--workers=')).at(-1)).toBe('--workers=1');
        expect(timed.filter((arg) => arg.startsWith('--output=')).at(-1)).toBe(
          '--output=/results/timing',
        );
        expect(timed.includes('--pass-with-no-tests'), id).toBe(scope !== 'all');
        expect(parallel, id).not.toContain('--pass-with-no-tests');
      }
    },
  );
});

describe('stage commands', () => {
  it('runs ci:local as the whole verify chain', () => {
    expect(commandText(stage('ci-local').command(CTX))).toBe('pnpm ci:local');
  });

  it('lints commits over the range from the base to HEAD and scans the whole history for secrets', () => {
    expect(commandText(stage('commitlint').command(CTX))).toContain('--from origin/main --to HEAD');
    const gitleaks = commandText(stage('gitleaks').command(CTX));
    expect(gitleaks).toContain('--full-history HEAD');
    expect(gitleaks).toContain('--config .gitleaks.toml');
    expect(stage('gitleaks').requires).toBe('gitleaks');
  });

  it('checks the scanner pins and the mutation canary with the package scripts CI uses', () => {
    expect(commandText(stage('tool-pins').command(CTX))).toBe('pnpm check:tool-pins');
    expect(commandText(stage('mutation-canary').command(CTX))).toBe(
      'pnpm exec tsx scripts/gates/check-mutation-kills.ts --canary',
    );
  });

  it('builds with the non-secret env of the CI build step and none of its secrets', () => {
    const buildStep = (ci.jobs.build?.steps ?? []).find((step) => step.name === 'Build');
    const plain = Object.entries(buildStep?.env ?? {}).filter(
      ([, value]) => !SECRET_REFERENCE.test(value),
    );
    expect(plain.length).toBeGreaterThan(0);
    const env = stage('build').command(CTX).env ?? {};
    for (const [key, value] of plain) expect(env[key], key).toBe(value);
    const secrets = Object.entries(buildStep?.env ?? {}).filter(([, value]) =>
      SECRET_REFERENCE.test(value),
    );
    for (const [key] of secrets) expect(env[key], key).toBeUndefined();
  });

  it('serves the build with the env CI gives the preview server, on the port it was given', () => {
    const legs: [string, string][] = [
      ['performance-desktop', '/tmp/server-perf-desktop.log'],
      ['performance-mobile', '/tmp/server-perf-mobile.log'],
    ];
    for (const [job, log] of legs) {
      const startStep = (ci.jobs[job]?.steps ?? []).find(
        (step) => step.name === 'Start preview server',
      );
      expect(startStep?.run).toBe(`pnpm start > ${log} 2>&1 &`);
      expect(SERVER.command).toEqual({ file: 'pnpm', args: ['start'], env: startStep?.env });
    }
    expect(SERVER.portEnv).toBe('PORT');
  });

  it('runs each functional Playwright project alone, on the origin it was given', () => {
    const functional = STAGES.filter((candidate) => candidate.id.startsWith('e2e-'));
    expect(functional.length).toBe(ci.jobs['e2e-functional']?.matrixProjects.length);
    for (const candidate of functional) {
      const command = candidate.command(CTX);
      if (candidate.id.endsWith(ES_COMPONENTS_SUFFIX)) {
        expect(commandText(command)).toBe(`${candidate.mirrors[0]} --workers=${WORKERS}`);
      }
      expect(command.env).toMatchObject({ CI: 'true', E2E_BASE_URL: CTX.origin });
      expect(candidate.server).toBe(true);
    }
  });

  it('runs the accessibility scan and the visual specs against the served build', () => {
    expect(commandText(stage('a11y').command(CTX))).toBe(
      `pnpm playwright test tests/a11y --workers=${WORKERS}`,
    );
    for (const project of ['chromium', 'chromium-mobile']) {
      const visual = stage(`visual-${project}`);
      expect(commandText(visual.command(CTX))).toBe(
        `pnpm playwright test --project=${project} tests/visual/visual.spec.ts tests/e2e/layout/design-system-components.spec.ts --workers=${WORKERS}`,
      );
      expect(visual.command(CTX).env?.ARGOS_TOKEN).toBeUndefined();
      expect(visual.server).toBe(true);
    }
  });

  it('runs the design-system components spec on chromium without the CI switch that ignores it', () => {
    const spec = stage('local-components-spec');
    const command = spec.command(CTX);
    expect(commandText(command)).toContain('tests/e2e/layout/design-system-components.spec.ts');
    expect(commandText(command)).toContain('--project=chromium');
    expect(command.env?.CI).toBeUndefined();
    expect(existsSync(join(ROOT, 'tests/e2e/layout/design-system-components.spec.ts'))).toBe(true);
    expect(spec.jobs).toEqual([]);
  });

  it('runs Lighthouse for desktop then mobile from a derived config in the work directory', () => {
    const desktop = commandText(stage('lhci-desktop').command(CTX));
    const mobile = commandText(stage('lhci-mobile').command(CTX));
    expect(desktop).toContain(`--config=${CTX.workDir}/lighthouserc.json`);
    expect(mobile).toContain(`--config=${CTX.workDir}/lighthouserc.mobile.json`);
    expect(ids.indexOf('lhci-desktop')).toBeLessThan(ids.indexOf('lhci-mobile'));
    expect(stage('lhci-desktop').server).toBe(true);
  });

  it('defaults the base to the remote main branch', () => {
    expect(DEFAULT_BASE).toBe('origin/main');
  });
});

describe('lighthouseConfig', () => {
  const SOURCE = {
    ci: {
      collect: { url: ['http://localhost:3000', 'http://localhost:3000/cv'], numberOfRuns: 2 },
      assert: { assertions: { 'categories:seo': ['error', { minScore: 1 }] } },
      upload: { target: 'temporary-public-storage' },
    },
  };

  it('points every url at the served port and keeps the path', () => {
    const derived = lighthouseConfig(SOURCE, 4321, '/tmp/out');
    expect(derived.ci.collect.url).toEqual(['http://localhost:4321', 'http://localhost:4321/cv']);
  });

  it('keeps the assertions and the collect settings untouched', () => {
    const derived = lighthouseConfig(SOURCE, 4321, '/tmp/out');
    expect(derived.ci.assert).toEqual(SOURCE.ci.assert);
    expect(derived.ci.collect.numberOfRuns).toBe(2);
  });

  it('writes the report to disk instead of uploading it', () => {
    const derived = lighthouseConfig(SOURCE, 4321, '/tmp/out');
    expect(derived.ci.upload).toEqual({ target: 'filesystem', outputDir: '/tmp/out' });
  });

  it('does not change the config it was given', () => {
    lighthouseConfig(SOURCE, 4321, '/tmp/out');
    expect(SOURCE.ci.upload.target).toBe('temporary-public-storage');
    expect(SOURCE.ci.collect.url[0]).toBe('http://localhost:3000');
  });

  it.each(['lighthouserc.json', 'lighthouserc.mobile.json'])(
    'sends nothing to public storage from the real %s',
    (file) => {
      const real = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
      const derived = JSON.stringify(lighthouseConfig(real, 4321, '/tmp/out'));
      expect(derived).not.toContain('temporary-public-storage');
      expect(derived).not.toContain('localhost:3000');
      expect(derived).toContain('localhost:4321');
    },
  );
});

describe('linux stages', () => {
  const E2E_JOB = 'e2e-functional';
  const PAGE_SPEC_ROOT = 'tests/e2e/';
  const matrix = ci.jobs[E2E_JOB]?.matrixProjects ?? [];
  const projectOf = (candidate: Stage): string =>
    /--project=(\S+)/.exec(commandText(candidate.command(CTX)))?.[1] ?? '';

  it('keeps the default run free of any linux stage', () => {
    expect(ids.filter((id) => id.startsWith('linux-'))).toEqual([]);
    expect(STAGES.some((candidate) => candidate.command(CTX).file === 'docker')).toBe(false);
  });

  it('declares the linux e2e stages not-run, with the flag that runs them, outside the default list', () => {
    expect(LINUX_NOT_RUN.id).toBe('linux e2e');
    expect(LINUX_NOT_RUN.reason).toContain('--linux');
    expect(NOT_RUN).not.toContain(LINUX_NOT_RUN);
  });

  it('has the five stages, WebKit first and Chromium last, each with a unique id', () => {
    expect(LINUX_STAGES.map((candidate) => candidate.id)).toEqual([
      'linux-e2e-webkit-desktop',
      'linux-e2e-webkit-mobile',
      'linux-e2e-webkit-desktop-components',
      'linux-e2e-webkit-mobile-components',
      'linux-e2e-chromium',
    ]);
    expect(new Set(LINUX_STAGES.map((candidate) => candidate.id)).size).toBe(LINUX_STAGES.length);
  });

  it('mirrors one project of the ci.yml functional matrix per stage', () => {
    for (const candidate of LINUX_STAGES) {
      const project = candidate.id.replace('linux-e2e-', '');
      expect(matrix, candidate.id).toContain(project);
      expect(candidate.jobs).toEqual([E2E_JOB]);
      expect(candidate.mirrors[0]).toContain(`--project=${project}`);
      expect(projectOf(candidate)).toBe(project);
    }
    expect(LINUX_PROJECTS.every((project) => matrix.includes(project))).toBe(true);
  });

  it('covers every project of the ci.yml functional matrix in the all scope, and five of them otherwise', () => {
    const projectsOf = (scope: 'gate' | 'changed' | 'all'): string[] =>
      linuxStages(scope, 1).map((candidate) => candidate.id.replace('linux-e2e-', ''));
    expect([...projectsOf('all')].sort()).toEqual([...matrix].sort());
    expect(projectsOf('gate')).toEqual(LINUX_PROJECTS);
    expect(projectsOf('changed')).toEqual(LINUX_PROJECTS);
    expect(projectsOf('all').slice(0, LINUX_PROJECTS.length)).toEqual(LINUX_PROJECTS);
    expect(projectsOf('all').slice(LINUX_PROJECTS.length)).toEqual([
      'chromium-mobile',
      'chromium-components',
      'chromium-mobile-components',
    ]);
  });

  it('runs the three extra projects whole as CI does, each a stage that serves and needs docker', () => {
    const extra = linuxStages('all', 1).slice(LINUX_PROJECTS.length);
    expect(extra).toHaveLength(3);
    for (const candidate of extra) {
      const project = candidate.id.replace('linux-e2e-', '');
      const text = commandText(candidate.command(CTX));
      expect(candidate.mirrors[0]).toContain(`--project=${project}`);
      expect(candidate.server).toBe(true);
      expect(candidate.requires).toBe('docker');
      expect(text).toContain(`--project=${project} `);
      if (project.endsWith('-components'))
        expect(text.trimEnd().endsWith('--output=/results')).toBe(true);
      else expect(text.endsWith('--output=/results tests/e2e/')).toBe(true);
    }
  });

  it('runs after every macOS stage, serves the build and needs docker', () => {
    const lastMac = Math.max(ids.indexOf('lhci-mobile'), ids.indexOf('lhci-desktop'));
    expect(lastMac).toBe(ids.length - 1);
    for (const candidate of LINUX_STAGES) {
      expect(candidate.server).toBe(true);
      expect(candidate.requires).toBe('docker');
      expect(candidate.unavailable).toBeTypeOf('function');
    }
  });

  it('gives the container a private build, loopback origin and isolated server settings', () => {
    for (const candidate of LINUX_STAGES) {
      const args = candidate.command({
        ...CTX,
        origin: null,
        port: null,
        workflowEnv: { LOCAL_TEST: 'workflow' },
        blank: { LOCAL_TEST: '', DEPLOY_SALT: '' },
      }).args;
      expect(args).toContain(`${ROOT}/.next:/build:ro`);
      expect(args).toContain('E2E_BASE_URL=http://127.0.0.1:3000');
      expect(args).toContain('LOCAL_TEST=');
      expect(args).toContain('DEPLOY_SALT=ci-build-salt');
      expect(args).toContain('E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json');
      expect(candidate.containerServer).toBe(true);
    }
  });

  it('runs Linux WebKit serially and Chromium with two workers on the supplied port', () => {
    for (const candidate of LINUX_STAGES) {
      const text = commandText(candidate.command(CTX));
      const workers = candidate.id.startsWith('linux-e2e-webkit-') ? 1 : WORKERS;
      expect(text).toContain(`--workers=${workers}`);
      expect(text).toContain(`-e E2E_BASE_URL=${CTX.origin}`);
    }
  });

  it('names a gate spec that exists for every page and component project', () => {
    for (const spec of [...LINUX_GATE_SPECS, ...LINUX_GATE_COMPONENT_SPECS]) {
      expect(existsSync(join(ROOT, spec)), spec).toBe(true);
    }
    expect(LINUX_GATE_SPECS.every((spec) => spec.startsWith(PAGE_SPEC_ROOT))).toBe(true);
    expect(LINUX_GATE_SPECS).toContain('tests/e2e/journeys/drawer-dialog.spec.ts');
    expect(LINUX_GATE_SPECS).toContain('tests/e2e/journeys/drawer-exit-interactive.spec.ts');
  });

  it('puts no visual or accessibility spec in any scope', () => {
    for (const scope of ['gate', 'all'] as const) {
      for (const candidate of linuxStages(scope, 1)) {
        const text = commandText(candidate.command(CTX));
        expect(text).not.toContain('tests/visual');
        expect(text).not.toContain('tests/a11y');
      }
    }
  });

  it('runs the gate set on the page projects and the component gate on the component projects', () => {
    const page = commandText(LINUX_STAGES[0]?.command(CTX) ?? { file: '', args: [] });
    const args = LINUX_STAGES[2]?.command(CTX).args ?? [];
    const component = args.slice(args.lastIndexOf('sh') + 1).join(' ');
    for (const spec of LINUX_GATE_SPECS) expect(page).toContain(spec.replaceAll('.', '\\.'));
    for (const spec of LINUX_GATE_COMPONENT_SPECS) {
      expect(component).toContain(spec.replaceAll('.', '\\.'));
    }
    expect(component).not.toContain(PAGE_SPEC_ROOT);
  });

  it('runs the whole matrix project in the all scope', () => {
    const all = linuxStages('all', 1);
    const page = commandText(all[0]?.command(CTX) ?? { file: '', args: [] });
    const component = commandText(all[2]?.command(CTX) ?? { file: '', args: [] });
    expect(page.endsWith('--project=webkit-desktop --workers=1 --output=/results tests/e2e/')).toBe(
      true,
    );
    for (const spec of LINUX_GATE_SPECS) expect(page).not.toContain(spec.replaceAll('.', '\\.'));
    expect(component.trimEnd().endsWith('--output=/results')).toBe(true);
  });
});

describe('the contact-redis stage', () => {
  const redis = stage('contact-redis');
  const command = redis.command(CTX);

  it('mirrors the contact-redis job and needs Docker', () => {
    expect(redis.jobs).toEqual(['contact-redis']);
    expect(redis.mirrors).toEqual(['pnpm test:redis']);
    expect(redis.requires).toBe('docker');
  });

  it('is no longer declared not-run', () => {
    expect(NOT_RUN.map((entry) => entry.id)).not.toContain('contact-redis');
  });

  it('starts a disposable redis:7-alpine bound to loopback only and tracks the container', () => {
    expect(command.file).toBe('sh');
    expect(command.args).toContain('redis:7-alpine');
    expect(command.args).toContain('127.0.0.1');
    expect(command.container?.name).toBe(command.args[3]);
    expect(command.container?.label).toBe(command.args[4]);
  });

  it('points REDIS_TEST_URL at the mapped loopback port and runs pnpm test:redis', () => {
    const script = command.args[1] ?? '';
    expect(script).toContain('--publish "$host::$port"');
    expect(script).toContain('REDIS_TEST_URL="redis://$host:$mapped" pnpm test:redis');
  });
});

const SEMGREP_PIN_IN_CI = /semgrep==(\d+\.\d+\.\d+)/.exec(
  readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'),
)?.[1] as string;
const OLD_SEMGREP = '1.169.0';
const SEMGREP_FIXTURE = 'scripts/gates/check-semgrep-fixture.ts';
const SEMGREP_BASELINE = 'scripts/gates/measure-semgrep-fp.ts';
const SUBPROCESS_TIMEOUT_MS = 30_000;

const semgrepWorkDirs: string[] = [];

afterEach(() => {
  for (const dir of semgrepWorkDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const semgrepScratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-full-semgrep-'));
  semgrepWorkDirs.push(dir);
  return dir;
};

const probeWith = (installed: string | undefined, binaries: string[]): SemgrepProbe => ({
  installed: () => installed,
  pinned: () => SEMGREP_PIN_IN_CI,
  has: (binary) => binaries.includes(binary),
});

describe('semgrepPlan: ci:full runs the pinned semgrep without depending on the global install', () => {
  const has =
    (...binaries: string[]) =>
    (binary: string) =>
      binaries.includes(binary);

  it('uses the installed semgrep when it is the pinned version, with no runner needed', () => {
    expect(semgrepPlan(SEMGREP_PIN_IN_CI, SEMGREP_PIN_IN_CI, has())).toEqual({
      runner: 'installed',
      pinned: SEMGREP_PIN_IN_CI,
    });
  });

  it('runs the pin through uvx when the installed version differs', () => {
    expect(semgrepPlan(OLD_SEMGREP, SEMGREP_PIN_IN_CI, has('uvx', 'pipx'))).toEqual({
      runner: 'uvx',
      pinned: SEMGREP_PIN_IN_CI,
    });
  });

  it('runs the pin through uvx when semgrep is not installed at all', () => {
    expect(semgrepPlan(undefined, SEMGREP_PIN_IN_CI, has('uvx'))).toEqual({
      runner: 'uvx',
      pinned: SEMGREP_PIN_IN_CI,
    });
  });

  it('falls back to pipx when uvx is missing', () => {
    expect(semgrepPlan(OLD_SEMGREP, SEMGREP_PIN_IN_CI, has('pipx'))).toEqual({
      runner: 'pipx',
      pinned: SEMGREP_PIN_IN_CI,
    });
  });

  it('is not run, naming the installed version, the pin and both runners, when none exists', () => {
    const { runner, problem } = semgrepPlan(OLD_SEMGREP, SEMGREP_PIN_IN_CI, has());
    expect(runner).toBeUndefined();
    expect(problem).toBe(
      `semgrep ${OLD_SEMGREP} is installed but CI pins ${SEMGREP_PIN_IN_CI}; the blocking steps run only on the pinned version; neither uvx nor pipx is installed to run semgrep==${SEMGREP_PIN_IN_CI}`,
    );
  });

  it('is not run when the pin cannot be read, whatever runner exists', () => {
    expect(semgrepPlan(OLD_SEMGREP, undefined, has('uvx')).problem).toContain('pin');
  });
});

describe('semgrepWrapperScript: the pinned version CI installs is the one the wrapper requests', () => {
  it('asks uvx for the exact pin, ignoring the machine release cutoff, and forwards its arguments', () => {
    const script = semgrepWrapperScript('uvx', SEMGREP_PIN_IN_CI);
    expect(script).toContain(`--from semgrep==${SEMGREP_PIN_IN_CI} semgrep "$@"`);
    expect(script).toContain('--exclude-newer');
  });

  it('asks pipx for the exact pin and forwards its arguments', () => {
    expect(semgrepWrapperScript('pipx', SEMGREP_PIN_IN_CI)).toContain(
      `pipx run --spec semgrep==${SEMGREP_PIN_IN_CI} semgrep "$@"`,
    );
  });
});

describe('the semgrep stages hand the runner to the gate scripts', () => {
  const stages = (probe: SemgrepProbe): Stage[] => [
    semgrepStage('semgrep-selftest', 'self-test', SEMGREP_FIXTURE, probe),
    semgrepStage('semgrep-fp-baseline', 'baseline', SEMGREP_BASELINE, probe),
  ];
  const context = (workDir: string): StageContext => ({ ...CTX, workDir });

  it('points SEMGREP_BIN at a wrapper in the work directory when a runner is needed', () => {
    for (const candidate of stages(probeWith(OLD_SEMGREP, ['uvx']))) {
      const workDir = semgrepScratch();
      const ctx = context(workDir);
      expect(candidate.unavailable?.(ctx)).toBeUndefined();
      candidate.prepare?.(ctx);
      const command = candidate.command(ctx);
      expect(command.env).toEqual({ SEMGREP_BIN: join(workDir, 'semgrep-pinned') });
      expect(() => accessSync(join(workDir, 'semgrep-pinned'), constants.X_OK)).not.toThrow();
    }
  });

  it('leaves SEMGREP_BIN alone and writes no wrapper when the installed version is the pin', () => {
    for (const candidate of stages(probeWith(SEMGREP_PIN_IN_CI, ['uvx']))) {
      const workDir = semgrepScratch();
      const ctx = context(workDir);
      expect(candidate.unavailable?.(ctx)).toBeUndefined();
      candidate.prepare?.(ctx);
      expect(candidate.command(ctx).env).toBeUndefined();
      expect(existsSync(join(workDir, 'semgrep-pinned'))).toBe(false);
    }
  });

  it('is not run with the exact reason when neither runner exists', () => {
    for (const candidate of stages(probeWith(OLD_SEMGREP, []))) {
      expect(candidate.unavailable?.(context(semgrepScratch()))).toBe(
        `semgrep ${OLD_SEMGREP} is installed but CI pins ${SEMGREP_PIN_IN_CI}; the blocking steps run only on the pinned version; neither uvx nor pipx is installed to run semgrep==${SEMGREP_PIN_IN_CI}`,
      );
    }
  });

  it(
    'runs the wrapper through the runner with the pinned spec and the arguments the gate passes',
    () => {
      const workDir = semgrepScratch();
      const bin = join(semgrepScratch(), 'bin');
      mkdirSync(bin);
      const log = join(workDir, 'runner-args.txt');
      writeFileSync(join(bin, 'uvx'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`, {
        mode: 0o755,
      });
      const ctx = context(workDir);
      const [selftest] = stages(probeWith(OLD_SEMGREP, ['uvx']));
      selftest?.prepare?.(ctx);
      const run = spawnSync(
        join(workDir, 'semgrep-pinned'),
        ['scan', '--config', '.semgrep', 'some/dir'],
        { env: { NODE_ENV: 'test', PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' },
      );
      expect(run.status).toBe(0);
      const args = readFileSync(log, 'utf8').trim().split('\n');
      expect(args).toContain(`semgrep==${SEMGREP_PIN_IN_CI}`);
      expect(args.slice(-4)).toEqual(['scan', '--config', '.semgrep', 'some/dir']);
    },
    SUBPROCESS_TIMEOUT_MS,
  );
});

describe('the registered semgrep stages', () => {
  it('no longer require a global semgrep binary, so the pinned runner can supply it', () => {
    for (const id of ['semgrep-selftest', 'semgrep-fp-baseline']) {
      const found = STAGES.find((candidate) => candidate.id === id);
      expect(found?.requires).toBeUndefined();
      expect(typeof found?.unavailable).toBe('function');
    }
  });
});
