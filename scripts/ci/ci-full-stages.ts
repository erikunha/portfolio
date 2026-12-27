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
  CONTAINER_SCRIPT,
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

export interface StageContext {
  root: string;
  base: string;
  port: number | null;
  origin: string | null;
  workDir: string;
  workflowEnv?: Record<string, string>;
  blank?: Record<string, string>;
  listing?: boolean;
  fresh?: boolean;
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
  needsBuild?: boolean;
  specFiles?: boolean;
  recordScope?: (base: string) => string;
  selectionFlag?: string;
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
const TIMED_TAG = '@timing';
const TIMED_WORKERS = 1;
const TIMED_RESULTS_SUBDIRECTORY = 'timing';
const RESULTS_DIRECTORY = 'test-results';
const UNTIMED_ONLY = `--grep-invert=${TIMED_TAG}`;
const OUTPUT_FLAG = '--output=';
export const NO_TESTS_ALLOWED = '--pass-with-no-tests';
const PLAYWRIGHT_TEST = 'pnpm playwright test';
const CONTAINER_PLAYWRIGHT_RUN = `exec ${PLAYWRIGHT_TEST} "$@"`;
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

type SemgrepRunner = 'installed' | typeof UVX | typeof PIPX;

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
    specFiles: true,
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

const timedOnly = (resultsDirectory: string): string[] => [
  `--grep=${TIMED_TAG}`,
  `--workers=${TIMED_WORKERS}`,
  `${OUTPUT_FLAG}${resultsDirectory}/${TIMED_RESULTS_SUBDIRECTORY}`,
];

const splitByTiming = (untimed: readonly string[], timed: readonly string[]): string =>
  [
    '{ status=0',
    `${PLAYWRIGHT_TEST} "$@" ${[UNTIMED_ONLY, ...untimed].join(COMMAND_SEPARATOR)} || status=$?`,
    `${PLAYWRIGHT_TEST} "$@" ${timed.join(COMMAND_SEPARATOR)} || status=$?`,
    'exit "$status"; }',
  ].join('; ');

const e2eStage = (project: string): Stage => {
  const stage = playwright(`e2e-${project}`, `Functional e2e on ${project}`, ['e2e-functional']);
  if (isComponentProject(project)) return stage;
  const selection = `--project=${project}`;
  const mirrored = (flags: readonly string[]): string =>
    [PLAYWRIGHT_TEST, selection, ...flags, PAGE_SPECS].join(COMMAND_SEPARATOR);
  const script = splitByTiming([`--workers=${WORKERS}`], timedOnly(RESULTS_DIRECTORY));
  return {
    ...stage,
    mirrors: [...stage.mirrors, mirrored([UNTIMED_ONLY]), mirrored(timedOnly(RESULTS_DIRECTORY))],
    command: (ctx) => ({
      file: 'sh',
      args: ['-c', script, 'sh', selection, PAGE_SPECS],
      env: playwrightEnv(ctx),
    }),
  };
};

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
    args: ['lhci', `--config=${join(ctx.workDir, configFile)}`],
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

const REDIS_IMAGE = 'redis:7-alpine';
const REDIS_PORT = '6379';
const REDIS_READY_TRIES = 15;
const REDIS_LOOPBACK = '127.0.0.1';
const CONTACT_REDIS_ID = 'contact-redis';

const REDIS_STAGE_SCRIPT = [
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
  {
    line: 'pnpm ci:local',
    extra: {
      command: (ctx) => ({
        file: 'pnpm',
        args: ['ci:local', ...(ctx.fresh === true ? ['--fresh'] : [])],
      }),
    },
  },
);

const READS_BUILD: Partial<Stage> = { needsBuild: true };

const GATE_STAGES: readonly Stage[] = [
  {
    id: 'commitlint',
    title: 'Commit messages',
    jobs: [],
    mirrors: [],
    steps: ['Lint commit messages'],
    recordScope: (base) => base,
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
  gate('dead-code', 'No unused file, export or dependency', ['quality-fast']),
  gate('lockfile-trust', 'Lockfile publish trust', ['unit'], {
    steps: ['Lockfile publish-trust check'],
  }),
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
  gate('bundle-check', 'Bundle size gate', ['build'], READS_BUILD),
  gate('process-shim', 'Process shim reads gate', ['build'], READS_BUILD),
  gate('route-js-check', 'Per-route JS budget gate', ['build'], READS_BUILD),
  gate('critical-bytes', 'Critical-path bytes gate', ['build'], READS_BUILD),
  gate('flight-payload', 'Flight payload gate', ['build'], READS_BUILD),
  gate('check:route-table', 'Route table matches the build', ['build'], READS_BUILD),
  contactRedis(),
  playwright('a11y', 'Accessibility scan (tests/a11y)', [PERFORMANCE_MOBILE_JOB]),
  playwright('inp', 'Lab INP guard (tests/inp)', [PERFORMANCE_MOBILE_JOB]),
  ...E2E_PROJECTS.map(e2eStage),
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

const LINUX_ALL_ONLY_PROJECTS = [
  'chromium-mobile',
  'chromium-components',
  'chromium-mobile-components',
];

const CHANGED_PLACEHOLDER = '<specs-changed-since-the-merge-base>';
export const LINUX_STAGE_PREFIX = 'linux-e2e-';

function linuxSpecs(scope: LinuxScope, project: string, ctx: StageContext): string[] {
  if (scope === 'all') return isComponentProject(project) ? [] : [PAGE_SPECS];
  const gateSpecs = isComponentProject(project) ? LINUX_GATE_COMPONENT_SPECS : LINUX_GATE_SPECS;
  if (scope === 'gate') return [...gateSpecs];
  const changed =
    ctx.listing === true
      ? [CHANGED_PLACEHOLDER]
      : changedSpecs({ root: ctx.root, base: ctx.base, project });
  return mergeSpecs(gateSpecs, changed);
}

const CONTAINER_ORIGIN = 'http://127.0.0.1:3000';

function splitInContainer(command: StageCommand, scope: LinuxScope): StageCommand {
  const output = command.args.find((arg) => arg.startsWith(OUTPUT_FLAG));
  if (output === undefined || !CONTAINER_SCRIPT.endsWith(CONTAINER_PLAYWRIGHT_RUN)) {
    throw new Error('the container command no longer has the shape the timed split rewrites');
  }
  const timed = [
    ...timedOnly(output.slice(OUTPUT_FLAG.length)),
    ...(scope === 'all' ? [] : [NO_TESTS_ALLOWED]),
  ];
  const script = CONTAINER_SCRIPT.replace(CONTAINER_PLAYWRIGHT_RUN, () => splitByTiming([], timed));
  return {
    ...command,
    args: command.args.map((arg) => (arg === CONTAINER_SCRIPT ? script : arg)),
  };
}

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
    selectionFlag: `--linux=${scope}`,
    recordScope: (base) => (scope === 'changed' ? `${scope}:${base}` : scope),
    requires: 'docker',
    unavailable: (ctx) => dockerProblem(image(ctx)),
    prepare: (ctx) => {
      mkdirSync(join(ctx.workDir, LINUX_RESULTS_DIR, id), { recursive: true });
      pruneStaleVolumes(volume(ctx));
    },
    command: (ctx) => {
      const command = dockerStageCommand({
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
      });
      return isComponentProject(project) ? command : splitInContainer(command, scope);
    },
  };
}

export const linuxStages = (scope: LinuxScope, runId: number = process.pid): readonly Stage[] =>
  (scope === 'all' ? [...LINUX_PROJECTS, ...LINUX_ALL_ONLY_PROJECTS] : LINUX_PROJECTS).map(
    (project) => linuxStage(scope, project, runId),
  );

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
