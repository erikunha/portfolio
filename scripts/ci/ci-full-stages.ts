import { spawnSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';
import { GATES, gateCommand, gatesFor } from '../gates/manifest';
import {
  changedSpecs,
  containerEnv,
  containerLabel,
  containerName,
  dockerProblem,
  dockerStageCommand,
  isComponentProject,
  LINUX_RESULTS_DIR,
  type LinuxScope,
  linuxImage,
  lockfileHash,
  mergeSpecs,
  nodeModulesVolume,
  playwrightVersion,
  pruneStaleVolumes,
  readLockfile,
  readPnpmVersion,
} from './ci-full-linux';
import type { Workflow } from './ci-workflow';
import { verifyLeaves } from './verify';

export interface StageContext {
  root: string;
  base: string;
  port: number | null;
  origin: string | null;
  workDir: string;
  workflowEnv?: Record<string, string>;
  blank?: Record<string, string>;
  listing?: boolean;
}

export interface ContainerSpec {
  name: string;
  label: string;
}

export interface StageCommand {
  file: string;
  args: string[];
  env?: Record<string, string>;
  unset?: string[];
  container?: ContainerSpec;
}

export interface Stage {
  id: string;
  title: string;
  jobs: readonly string[];
  mirrors: readonly string[];
  steps: readonly string[];
  server?: boolean;
  containerServer?: boolean;
  requires?: string;
  unavailable?: (ctx: StageContext) => string | undefined;
  services?: readonly string[];
  produces?: 'build';
  prepare?: (ctx: StageContext) => void;
  command: (ctx: StageContext) => StageCommand;
}

export interface ServerSpec {
  command: StageCommand;
  portEnv: string;
}

export interface Exclusion {
  id: string;
  reason: string;
  job?: string;
}

export const DEFAULT_BASE = 'origin/main';
export const WORKERS = 2;

export const CI_BUILD_ENV = {
  DEPLOY_SALT: 'ci-build-salt',
  E2E_LINKS_FEED_FIXTURE: 'tests/e2e/fixtures/links-feed.json',
};
const PLAYWRIGHT_CI_ENV = { CI: 'true' };
const LOCAL_ORIGIN = /^http:\/\/localhost:3000/;
const COMPONENTS_SUFFIX = '-components';
const PAGE_SPECS = 'tests/e2e/';
const PERFORMANCE_DESKTOP_JOB = 'performance-desktop';
const PERFORMANCE_MOBILE_JOB = 'performance-mobile';
const GITLEAKS_HISTORY = '--full-history HEAD';
const SEMGREP_FIXTURE_SCRIPT = 'scripts/gates/check-semgrep-fixture.ts';
const SEMGREP_FP_SCRIPT = 'scripts/gates/measure-semgrep-fp.ts';
const SEMGREP_BASELINE_SCRIPT = 'scripts/gates/check-semgrep-baseline.ts';
const SEMGREP_BASELINE_ARGS = ['--sarif', 'semgrep.sarif'];
const CI_WORKFLOW_FILE = '.github/workflows/ci.yml';
const SEMGREP_PIN = /semgrep==(\d+\.\d+\.\d+)/;
const SEMGREP_VERSION_LINE = /^(\d+\.\d+\.\d+)\s*$/m;
const SEMGREP_PROBE_TIMEOUT_MS = 30_000;
const SEMGREP_WRAPPER = 'semgrep-pinned';
const SEMGREP_WRAPPER_MODE = 0o755;
const SEMGREP_BIN_VARIABLE = 'SEMGREP_BIN';
const SEMGREP_PACKAGE = 'semgrep';
const UVX = 'uvx';
const PIPX = 'pipx';
const COMPOUND = '&&';
const PNPM_PREFIX = 'pnpm ';
const VERIFY_RUNNER = 'tsx scripts/ci/verify.ts';

export const SERVER: ServerSpec = {
  command: { file: 'pnpm', args: ['start'], env: { ...CI_BUILD_ENV } },
  portEnv: 'PORT',
};

export function semgrepVersionProblem(
  installed: string | undefined,
  pinned: string | undefined,
): string | undefined {
  if (pinned === undefined) return `the semgrep pin could not be read from ${CI_WORKFLOW_FILE}`;
  if (installed === undefined) return `semgrep did not report a version; CI pins ${pinned}`;
  if (installed !== pinned) {
    return `semgrep ${installed} is installed but CI pins ${pinned}; the blocking steps run only on the pinned version`;
  }
  return undefined;
}

let probedSemgrepVersion: { value: string | undefined } | undefined;

function installedSemgrepVersion(): string | undefined {
  if (probedSemgrepVersion === undefined) {
    const probe = spawnSync('semgrep', ['--version'], {
      encoding: 'utf8',
      timeout: SEMGREP_PROBE_TIMEOUT_MS,
      env: { ...process.env, SEMGREP_ENABLE_VERSION_CHECK: '0' },
    });
    probedSemgrepVersion = {
      value: probe.error === undefined ? SEMGREP_VERSION_LINE.exec(probe.stdout)?.[1] : undefined,
    };
  }
  return probedSemgrepVersion.value;
}

function pinnedSemgrepVersion(root: string): string | undefined {
  try {
    return SEMGREP_PIN.exec(readFileSync(join(root, CI_WORKFLOW_FILE), 'utf8'))?.[1];
  } catch {
    return undefined;
  }
}

export function hasBinary(name: string): boolean {
  return (process.env.PATH ?? '').split(delimiter).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

export type SemgrepRunner = 'installed' | typeof UVX | typeof PIPX;

export interface SemgrepPlan {
  runner?: SemgrepRunner;
  pinned?: string;
  problem?: string;
}

export interface SemgrepProbe {
  installed: () => string | undefined;
  pinned: (root: string) => string | undefined;
  has: (binary: string) => boolean;
}

const defaultSemgrepProbe: SemgrepProbe = {
  installed: installedSemgrepVersion,
  pinned: pinnedSemgrepVersion,
  has: hasBinary,
};

export function semgrepPlan(
  installed: string | undefined,
  pinned: string | undefined,
  has: (binary: string) => boolean,
): SemgrepPlan {
  const mismatch = semgrepVersionProblem(installed, pinned);
  if (mismatch === undefined) return { runner: 'installed', ...(pinned ? { pinned } : {}) };
  if (pinned === undefined) return { problem: mismatch };
  if (has(UVX)) return { runner: UVX, pinned };
  if (has(PIPX)) return { runner: PIPX, pinned };
  return {
    problem: `${mismatch}; neither ${UVX} nor ${PIPX} is installed to run ${SEMGREP_PACKAGE}==${pinned}`,
  };
}

export function semgrepWrapperScript(runner: typeof UVX | typeof PIPX, pinned: string): string {
  const spec = `${SEMGREP_PACKAGE}==${pinned}`;
  const launch =
    runner === UVX
      ? `${UVX} --exclude-newer "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --from ${spec} ${SEMGREP_PACKAGE}`
      : `${PIPX} run --spec ${spec} ${SEMGREP_PACKAGE}`;
  return `#!/bin/sh\nexec ${launch} "$@"\n`;
}

export const semgrepStage = (
  id: string,
  title: string,
  invocation: string | readonly string[],
  probe: SemgrepProbe = defaultSemgrepProbe,
): Stage => {
  const args = [invocation].flat();
  const planFor = (ctx: StageContext): SemgrepPlan =>
    semgrepPlan(probe.installed(), probe.pinned(ctx.root), probe.has);
  const wrapperPath = (ctx: StageContext): string => join(ctx.workDir, SEMGREP_WRAPPER);
  return {
    id,
    title,
    jobs: ['semgrep'],
    mirrors: [commandText({ file: 'node', args })],
    steps: [],
    unavailable: (ctx) => planFor(ctx).problem,
    prepare: (ctx) => {
      const { runner, pinned } = planFor(ctx);
      if ((runner !== UVX && runner !== PIPX) || pinned === undefined) return;
      mkdirSync(ctx.workDir, { recursive: true });
      writeFileSync(wrapperPath(ctx), semgrepWrapperScript(runner, pinned));
      chmodSync(wrapperPath(ctx), SEMGREP_WRAPPER_MODE);
    },
    command: (ctx) => ({
      file: 'node',
      args: [...args],
      ...(existsSync(wrapperPath(ctx))
        ? { env: { [SEMGREP_BIN_VARIABLE]: wrapperPath(ctx) } }
        : {}),
    }),
  };
};

export const commandText = (command: StageCommand): string =>
  [command.file, ...command.args].join(' ');

const COMMAND_SEPARATOR = ' ';

const plain = (
  id: string,
  title: string,
  jobs: readonly string[],
  { line, extra = {} }: { line: string; extra?: Partial<Stage> },
): Stage => {
  const [file = '', ...args] = line.split(COMMAND_SEPARATOR);
  return {
    id,
    title,
    jobs,
    mirrors: extra.mirrors ?? [line],
    steps: [],
    command: () => ({ file, args }),
    ...extra,
  };
};

const gate = (
  id: string,
  title: string,
  jobs: readonly string[],
  extra: Partial<Stage> = {},
): Stage => plain(id, title, jobs, { line: gateCommand(id), extra });

const playwrightEnv = (ctx: StageContext): Record<string, string> => ({
  ...PLAYWRIGHT_CI_ENV,
  E2E_BASE_URL: ctx.origin ?? '',
});

const playwright = (
  id: string,
  title: string,
  jobs: readonly string[],
  env: (ctx: StageContext) => Record<string, string> = playwrightEnv,
): Stage => {
  const mirror = gateCommand(id);
  const [file = '', ...args] = mirror.split(COMMAND_SEPARATOR);
  return {
    id,
    title,
    jobs,
    mirrors: [mirror],
    steps: [],
    server: true,
    command: (ctx) => ({ file, args: [...args, `--workers=${WORKERS}`], env: env(ctx) }),
  };
};

const withoutCi = (stage: Stage): Stage => ({
  ...stage,
  command: (ctx) => ({ ...stage.command(ctx), unset: ['CI'] }),
});

const E2E_PROJECTS = [
  'chromium',
  'chromium-mobile',
  'webkit-desktop',
  'webkit-mobile',
  'chromium-components',
  'chromium-mobile-components',
  'webkit-desktop-components',
  'webkit-mobile-components',
];

const e2eMirror = (project: string): string =>
  project.endsWith(COMPONENTS_SUFFIX)
    ? `pnpm playwright test --project=${project}`
    : `pnpm playwright test --project=${project} ${PAGE_SPECS}`;

const lighthouse = (id: string, title: string, job: string, configFile: string): Stage => ({
  id,
  title,
  jobs: [job],
  mirrors: [gateCommand(id)],
  steps: [],
  server: true,
  prepare: (ctx) => {
    const source = JSON.parse(readFileSync(join(ctx.root, configFile), 'utf8'));
    const derived = lighthouseConfig(source, ctx.port ?? 0, join(ctx.workDir, `${id}-report`));
    writeFileSync(join(ctx.workDir, configFile), JSON.stringify(derived, null, 2));
  },
  command: (ctx) => ({
    file: 'pnpm',
    args: ['exec', 'lhci', 'autorun', `--config=${join(ctx.workDir, configFile)}`],
  }),
});

interface LighthouseConfig {
  ci: {
    collect: { url: string[]; [key: string]: unknown };
    [key: string]: unknown;
  };
}

export function lighthouseConfig<T extends LighthouseConfig>(
  config: T,
  port: number,
  outputDir: string,
): T {
  const copy = JSON.parse(JSON.stringify(config)) as T;
  copy.ci.collect.url = copy.ci.collect.url.map((url) =>
    url.replace(LOCAL_ORIGIN, `http://localhost:${port}`),
  );
  copy.ci.upload = { target: 'filesystem', outputDir };
  return copy;
}

export const REDIS_IMAGE = 'redis:7-alpine';
export const REDIS_PORT = '6379';
const REDIS_READY_TRIES = 15;
const REDIS_LOOPBACK = '127.0.0.1';
const CONTACT_REDIS_ID = 'contact-redis';

export const REDIS_STAGE_SCRIPT = [
  'name="$1"; label="$2"; image="$3"; port="$4"; tries="$5"; host="$6"',
  'docker run --detach --name "$name" --label "$label" --publish "$host::$port" "$image" >/dev/null',
  'n=0',
  'until docker exec "$name" redis-cli ping >/dev/null 2>&1; do n=$((n+1)); [ "$n" -lt "$tries" ] || { echo "redis did not become ready" >&2; exit 1; }; sleep 1; done',
  'mapped="$(docker port "$name" "$port/tcp" | head -n 1 | sed "s/.*://")"',
  'REDIS_TEST_URL="redis://$host:$mapped" pnpm test:redis',
].join('\n');

const contactRedis = (runId: number = process.pid): Stage => ({
  id: CONTACT_REDIS_ID,
  title: 'Contact outbox scripts against Redis 7 (Docker)',
  jobs: [CONTACT_REDIS_ID],
  mirrors: ['pnpm test:redis'],
  steps: [],
  requires: 'docker',
  services: [REDIS_IMAGE, REDIS_PORT],
  unavailable: () => dockerProblem(REDIS_IMAGE),
  command: () => ({
    file: 'sh',
    args: [
      '-c',
      REDIS_STAGE_SCRIPT,
      'sh',
      containerName(runId, CONTACT_REDIS_ID),
      containerLabel(runId),
      REDIS_IMAGE,
      REDIS_PORT,
      String(REDIS_READY_TRIES),
      REDIS_LOOPBACK,
    ],
    container: {
      name: containerName(runId, CONTACT_REDIS_ID),
      label: containerLabel(runId),
    },
  }),
});

const CI_LOCAL_STAGE = plain(
  'ci-local',
  'Verify chain (pnpm ci:local)',
  ['quality-fast', 'typecheck', 'unit'],
  { line: 'pnpm ci:local' },
);

const GATE_STAGES: readonly Stage[] = [
  {
    id: 'commitlint',
    title: 'Commit messages',
    jobs: [],
    mirrors: [],
    steps: ['Lint commit messages'],
    command: (ctx) => ({
      file: 'pnpm',
      args: ['exec', 'commitlint', '--from', ctx.base, '--to', 'HEAD', '--verbose'],
    }),
  },
  gate('gitleaks-selftest', 'Gitleaks fires on its fixture', ['gitleaks'], {
    requires: 'gitleaks',
  }),
  {
    id: 'gitleaks',
    title: 'Secret scan of the full history',
    jobs: ['gitleaks'],
    mirrors: [],
    steps: ['Scan the history reachable from the checked-out commit'],
    requires: 'gitleaks',
    command: () => ({
      file: 'gitleaks',
      args: [
        'git',
        '.',
        '--no-banner',
        '--redact',
        '--config',
        '.gitleaks.toml',
        `--log-opts=${GITLEAKS_HISTORY}`,
      ],
    }),
  },
  gate('audit', 'Dependency vulnerability audit', ['unit']),
  gate('tool-pins', 'Scanner pins are current', []),
  gate('mutation-canary', 'Mutation runner canary', ['unit']),
  semgrepStage(
    'semgrep-selftest',
    'Semgrep vendored rules fire on the fixture',
    SEMGREP_FIXTURE_SCRIPT,
  ),
  semgrepStage('semgrep-fp-baseline', 'Semgrep false-positive baseline', SEMGREP_FP_SCRIPT),
  semgrepStage('semgrep-baseline', 'Semgrep findings match the baseline', [
    SEMGREP_BASELINE_SCRIPT,
    ...SEMGREP_BASELINE_ARGS,
  ]),
  {
    ...gate('build', 'Production build', ['build']),
    produces: 'build',
    command: () => ({ file: 'pnpm', args: ['build'], env: { ...CI_BUILD_ENV } }),
  },
  gate('bundle-check', 'Bundle size gate', ['build']),
  gate('route-js-check', 'Per-route JS budget gate', ['build']),
  gate('critical-bytes', 'Critical-path bytes gate', ['build']),
  gate('flight-payload', 'Flight payload gate', ['build']),
  contactRedis(),
  playwright('a11y', 'Accessibility scan (tests/a11y)', [PERFORMANCE_MOBILE_JOB]),
  playwright('inp', 'Lab INP guard (tests/inp)', [PERFORMANCE_MOBILE_JOB]),
  ...E2E_PROJECTS.map((project) =>
    playwright(`e2e-${project}`, `Functional e2e on ${project}`, ['e2e-functional']),
  ),
  ...['chromium', 'chromium-mobile'].map((project) =>
    playwright(`visual-${project}`, `Visual regression on ${project}`, ['e2e-visual-chromium']),
  ),
  withoutCi({
    ...playwright(
      'local-components-spec',
      'Design-system components spec on chromium (local baselines, no CI switch)',
      [],
      (ctx) => ({ E2E_BASE_URL: ctx.origin ?? '' }),
    ),
    mirrors: [],
  }),
  lighthouse('lhci-desktop', 'Lighthouse desktop', PERFORMANCE_DESKTOP_JOB, 'lighthouserc.json'),
  lighthouse(
    'lhci-mobile',
    'Lighthouse mobile',
    PERFORMANCE_MOBILE_JOB,
    'lighthouserc.mobile.json',
  ),
];

export function inManifestOrder(
  stages: readonly Stage[],
  gates: readonly { id: string }[] = gatesFor('ci-full', GATES),
): Stage[] {
  const byId = new Map(stages.map((stage) => [stage.id, stage]));
  const unlisted = stages.filter((stage) => !gates.some((entry) => entry.id === stage.id));
  if (unlisted.length > 0) {
    throw new Error(
      `stages missing from the gate manifest: ${unlisted.map((s) => s.id).join(', ')}`,
    );
  }
  return gates.map((entry) => {
    const stage = byId.get(entry.id);
    if (stage === undefined) throw new Error(`gate ${entry.id} has no ci:full stage`);
    return stage;
  });
}

export const STAGES: readonly Stage[] = [CI_LOCAL_STAGE, ...inManifestOrder(GATE_STAGES)];

export const LINUX_GATE_SPECS: readonly string[] = [
  'tests/e2e/journeys/drawer-exit-interactive.spec.ts',
  'tests/e2e/journeys/drawer-dialog.spec.ts',
  'tests/e2e/layout/drawer-dock-narrow.spec.ts',
  'tests/e2e/journeys/motion-switch.spec.ts',
  'tests/e2e/journeys/section-navigation.spec.ts',
  'tests/e2e/contracts/streamed-settle.spec.ts',
];

export const LINUX_GATE_COMPONENT_SPECS: readonly string[] = [
  'features/home/hero/ui/Hero/Hero.e2e.ts',
  'features/home/footer/ui/Footer.e2e.ts',
  'features/contact/ui/ContactForm/ContactForm.e2e.ts',
  'features/contact/ui/ContactSection/ContactSection.e2e.ts',
];

export const LINUX_PROJECTS = [
  'webkit-desktop',
  'webkit-mobile',
  'webkit-desktop-components',
  'webkit-mobile-components',
  'chromium',
];

export const LINUX_ALL_ONLY_PROJECTS = [
  'chromium-mobile',
  'chromium-components',
  'chromium-mobile-components',
];

export const CHANGED_PLACEHOLDER = '<specs-changed-since-the-merge-base>';
export const LINUX_STAGE_PREFIX = 'linux-e2e-';

function linuxSpecs(scope: LinuxScope, project: string, ctx: StageContext): string[] {
  if (scope === 'all') return isComponentProject(project) ? [] : [PAGE_SPECS];
  const gate = isComponentProject(project) ? LINUX_GATE_COMPONENT_SPECS : LINUX_GATE_SPECS;
  if (scope === 'gate') return [...gate];
  const changed =
    ctx.listing === true
      ? [CHANGED_PLACEHOLDER]
      : changedSpecs({ root: ctx.root, base: ctx.base, project });
  return mergeSpecs(gate, changed);
}

const CONTAINER_ORIGIN = 'http://127.0.0.1:3000';

function linuxStage(scope: LinuxScope, project: string, runId: number): Stage {
  const id = `${LINUX_STAGE_PREFIX}${project}`;
  const lockfile = (ctx: StageContext): string => readLockfile(ctx.root);
  const image = (ctx: StageContext): string => linuxImage(playwrightVersion(lockfile(ctx)));
  const volume = (ctx: StageContext): string => nodeModulesVolume(lockfileHash(lockfile(ctx)));
  return {
    id,
    title: `Linux e2e on ${project} (Docker, CI image)`,
    jobs: ['e2e-functional'],
    mirrors: [e2eMirror(project)],
    steps: [],
    server: true,
    containerServer: true,
    requires: 'docker',
    unavailable: (ctx) => dockerProblem(image(ctx)),
    prepare: (ctx) => {
      mkdirSync(join(ctx.workDir, LINUX_RESULTS_DIR, id), { recursive: true });
      pruneStaleVolumes(volume(ctx));
    },
    command: (ctx) =>
      dockerStageCommand({
        root: ctx.root,
        workDir: ctx.workDir,
        stageId: id,
        project,
        image: image(ctx),
        volume: volume(ctx),
        runId,
        origin: ctx.origin ?? CONTAINER_ORIGIN,
        env: containerEnv(
          { ...ctx.workflowEnv, ...ctx.blank, ...CI_BUILD_ENV },
          readPnpmVersion(ctx.root),
        ),
        specs: linuxSpecs(scope, project, ctx),
      }),
  };
}

export const linuxStages = (scope: LinuxScope, runId: number = process.pid): readonly Stage[] =>
  (scope === 'all' ? [...LINUX_PROJECTS, ...LINUX_ALL_ONLY_PROJECTS] : LINUX_PROJECTS).map(
    (project) => linuxStage(scope, project, runId),
  );

export const LINUX_STAGES: readonly Stage[] = linuxStages('gate');

export const LINUX_NOT_RUN: Exclusion = {
  id: 'linux e2e',
  reason:
    'pass --linux[=gate|changed|all] to run the WebKit and Chromium e2e stages in the CI Linux image',
};

export const NOT_RUN: readonly Exclusion[] = [
  {
    id: 'ci-gate',
    job: 'ci-gate',
    reason: 'aggregates the results of the other jobs; ci:full reports them itself',
  },
  {
    id: 'performance',
    job: 'performance',
    reason:
      'aggregates the two performance legs; ci:full runs each leg as its own stage, so the verdict comes from the stage table',
  },
  {
    id: 'test',
    job: 'test',
    reason:
      'aggregates the unit shards and unit-coverage under the check name the ruleset requires; ci:full runs the unit suite as the ci-local stage',
  },
  {
    id: 'ai-eval',
    reason:
      'ai-eval.yml spends model gateway credits for an open PR labelled ai-eval, once per LLM content',
  },
  {
    id: 'ask:eval',
    reason: 'spends model gateway credits; run pnpm ask:eval by hand after editing its inputs',
  },
  {
    id: 'detect-changes',
    job: 'detect-changes',
    reason: 'decides which jobs a PR runs; ci:full runs every stage whatever changed',
  },
  {
    id: 'dependency-review',
    job: 'dependency-review',
    reason: 'reads the GitHub dependency graph of a pull request',
  },
  {
    id: 'unit-coverage',
    job: 'unit-coverage',
    reason:
      'merges the blobs the CI test shards recorded; ci:local runs the whole suite in one piece with the same coverage thresholds',
  },
  {
    id: 'coverage-comment',
    job: 'coverage-comment',
    reason: 'posts a comment on a GitHub pull request',
  },
  {
    id: 'attest-build',
    job: 'attest-build',
    reason: 'signs the build with GitHub OIDC on main only',
  },
];

const containerPort = (port: string): string => port.split(':').at(-1) ?? port;

export function serviceDriftProblems(
  workflow: Workflow,
  notRun: readonly Exclusion[] = NOT_RUN,
  stages: readonly Stage[] = STAGES,
): string[] {
  return Object.values(workflow.jobs).flatMap((job) => {
    const services = Object.entries(job.services);
    if (services.length === 0) return [];
    const started = stages.find(
      (candidate) => candidate.services !== undefined && candidate.jobs.includes(job.id),
    );
    if (started?.services !== undefined) {
      const known = started.services;
      return services.flatMap(([name, service]) =>
        [service.image, ...service.ports.map(containerPort)]
          .filter((value) => !known.includes(value))
          .map(
            (value) =>
              `${job.id} service ${name} uses ${value} but the stage ${started.id} does not start it`,
          ),
      );
    }
    const declared = notRun.find((entry) => entry.job === job.id);
    if (declared === undefined) {
      return [
        `${job.id} starts services (${services.map(([name]) => name).join(', ')}) that ci:full neither runs nor declares not-run`,
      ];
    }
    return services.flatMap(([name, service]) =>
      [service.image, ...service.ports]
        .filter((value) => !declared.reason.includes(value))
        .map(
          (value) =>
            `${job.id} service ${name} uses ${value} but the not-run reason of ${declared.id} does not name it`,
        ),
    );
  });
}

export const UNMIRRORED_CI_STEPS: ReadonlyMap<string, string> = new Map([
  ...['desktop', 'mobile'].map(
    (profile) =>
      [
        `Select the Lighthouse URL part (${profile})`,
        'ci:full collects the whole URL list in one stage per profile',
      ] as const,
  ),
  ['Install', 'the local checkout already has its dependencies installed'],
  ['Check if pnpm-lock.yaml changed', 'ci:full runs the audit whatever changed'],
  ['Check if the mutation runner surface changed', 'ci:full runs the canary whatever changed'],
  ['Download gitleaks release tarball', 'the local gitleaks is the one installed on this machine'],
  [
    'Install gitleaks (checksum-verified, exact-pinned)',
    'the local gitleaks is the one installed on this machine',
  ],
  ['Fail on findings', 'the gitleaks stage fails on any non-zero exit of the scan'],
  [
    'Install Semgrep (exact-pinned) and resolve its path',
    'the semgrep stages compare the installed version with the pin and report a difference as not-run',
  ],
  [
    'Assert Semgrep produced a report',
    'the semgrep-baseline stage fails when the scan did not run',
  ],
  ['Write the build provenance manifest', 'only the attestation on main reads it'],
  ['Runner image version', 'names the GitHub runner image for the browser cache key'],
  ['Playwright version', 'names the Playwright release for the apt cache key'],
  [
    'Prepare apt cache directory',
    'a local machine installs browser dependencies through its own package manager',
  ],
  ['Install Playwright Chromium (for axe-core scan)', 'browsers are installed once per machine'],
  ['Start preview server', 'the runner starts a fresh server for each stage that serves'],
  ['Wait for server', 'the runner waits for the server it started before each stage'],
  ['Wait for the Argos reference of the merge base', 'needs a pull request and the Argos token'],
  ['Regenerate visual baselines (workflow_dispatch only)', 'runs only on a manual dispatch'],
]);

const SUPERSEDED_BY: Record<string, string> = {
  'pnpm check': 'pnpm biome ci --error-on-warnings .',
  'pnpm test': 'pnpm test:coverage',
};

export const QUALITY_FAST_CI_ONLY_STEPS: ReadonlyMap<string, string> = new Map([
  ['Install', 'the local checkout already has its dependencies installed'],
  ['Lint branch name', 'the pre-push hook enforces the branch name before the push leaves'],
  ['Lint commit messages', 'the commit-msg hook runs commitlint on every local commit'],
]);

export function chainLeaves(scripts: Record<string, string>, name: string): string[] {
  const body = scripts[name] ?? '';
  if (body.trim() === VERIFY_RUNNER) return verifyLeaves();
  return body
    .split(COMPOUND)
    .map((part) => part.trim())
    .flatMap((part) => {
      const target = part.startsWith(PNPM_PREFIX) ? part.slice(PNPM_PREFIX.length) : undefined;
      const nested = target === undefined ? undefined : scripts[target];
      return target !== undefined &&
        (nested?.includes(COMPOUND) || nested?.trim() === VERIFY_RUNNER)
        ? chainLeaves(scripts, target)
        : [part];
    });
}

export function coveredByCi(
  leaf: string,
  ciCommands: string[],
  scripts: Record<string, string>,
): boolean {
  const target = leaf.startsWith(PNPM_PREFIX) ? leaf.slice(PNPM_PREFIX.length) : undefined;
  const spelled = target === undefined ? undefined : scripts[target];
  const accepted = new Set([leaf, spelled, SUPERSEDED_BY[leaf]].filter((v) => v !== undefined));
  return ciCommands.some((command) => accepted.has(command.trim()));
}
