import { trackedFiles } from '@/scripts/lib/git';

const SNAPSHOT_DIRECTORY = '-snapshots/';
const COMPONENTS_PROJECT = 'chromium';
const LINUX_PLATFORM = 'linux';
const COMPONENTS_PLATFORMS = ['darwin', LINUX_PLATFORM];
const LINUX_SNAPSHOT_SUFFIX = `-${LINUX_PLATFORM}.png`;
const TRUE_ENV_VALUE = 'true';
const UNIT_JOB = 'unit';
const MANUAL_WORKFLOW_EVENT = 'workflow_dispatch';
const CAPTURE_LITERAL = /'([a-z0-9-]+)\.png'/g;

type BaselineEnvironment = Readonly<Record<string, string | undefined>>;

export function capturedStems(source: string): string[] {
  return [...source.matchAll(CAPTURE_LITERAL)].map((match) => match[1] ?? '');
}

function expectedBaselines(spec: string, stems: string[]): string[] {
  return stems.flatMap((stem) =>
    COMPONENTS_PLATFORMS.map(
      (platform) => `${spec}${SNAPSHOT_DIRECTORY}${stem}-${COMPONENTS_PROJECT}-${platform}.png`,
    ),
  );
}

function requiresLinuxBaseline(env: BaselineEnvironment): boolean {
  return (
    Boolean(env.GITHUB_ACTIONS) &&
    !(
      env.GITHUB_ACTIONS === TRUE_ENV_VALUE &&
      env.GITHUB_JOB === UNIT_JOB &&
      env.GITHUB_EVENT_NAME === MANUAL_WORKFLOW_EVENT &&
      env.E2E_UPDATE_VISUAL_BASELINES === TRUE_ENV_VALUE
    )
  );
}

export function componentBaselineGaps(
  spec: string,
  stems: string[],
  files: string[],
  env: BaselineEnvironment,
): { missing: string[]; stray: string[] } {
  const expected = expectedBaselines(spec, stems);
  const present = files.filter((file) => file.startsWith(`${spec}${SNAPSHOT_DIRECTORY}`));
  const requireLinux = requiresLinuxBaseline(env);
  return {
    missing: expected.filter(
      (file) => !present.includes(file) && (requireLinux || !file.endsWith(LINUX_SNAPSHOT_SUFFIX)),
    ),
    stray: present.filter((file) => !expected.includes(file)),
  };
}

export function trackedComponentBaselineGaps(
  spec: string,
  stems: string[],
  env: BaselineEnvironment,
  root: string,
): { missing: string[]; stray: string[] } {
  const snapshots = trackedFiles([`${spec}${SNAPSHOT_DIRECTORY}`], { cwd: root });
  return componentBaselineGaps(spec, stems, snapshots, env);
}
