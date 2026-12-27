import { type Exclusion, NOT_RUN, STAGES, type Stage } from '@/scripts/ci/ci-full-stages';
import type { Workflow } from '@/scripts/ci/ci-workflow';
import { verifyLeaves } from '@/scripts/ci/verify';

const COMPOUND = '&&';
const PNPM_PREFIX = 'pnpm ';
const VERIFY_RUNNER = 'tsx scripts/ci/verify.ts';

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
  [
    'Reuse an earlier page pass',
    'it only prints which earlier run passed; ci:full runs every spec',
  ],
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
  [
    'Dead code',
    'the dead-code stage of ci:full runs it, because two knip passes are too slow for the edit loop',
  ],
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
