import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import strykerConfig from '@/stryker.config.mjs';
import { isMain } from '../lib/is-main.ts';
import { CANARY_FILE, CANARY_REPORT_ENV } from './stryker-canary.config.mjs';

export interface MutationReportMutant {
  status: string;
  coveredBy?: string[];
  testsCompleted?: number;
}

export interface MutationReport {
  files?: Record<string, { mutants?: MutationReportMutant[] }>;
}

export interface Assessment {
  ok: boolean;
  reason: string;
}

export interface CanaryResult {
  code: 0 | 1 | 2;
  message: string;
}

export interface MainOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
}

export interface AssessOptions {
  breakThreshold?: number | null;
  requireKillIn?: string | null;
}

export interface RunnerOutcome {
  status: number | null;
  output: string;
}

const KILLED = 'Killed';
const SURVIVED = 'Survived';
const DETECTED = new Set([KILLED, 'Timeout']);
const SCOREABLE = new Set([...DETECTED, SURVIVED, 'NoCoverage']);
const PERCENT = 100;
const SCORE_DIGITS = 1;
const CANARY_CONFIG = 'scripts/gates/stryker-canary.config.mjs';
const STRYKER_TEMP_DIR = '.stryker-tmp';
const DRY_RUN_ARGS = [
  'exec',
  'stryker',
  'run',
  '--dryRunOnly',
  '--disableBail',
  '--reporters',
  'clear-text',
];
const DRY_RUN_FAILURE_MARKER = 'One or more tests failed in the initial test run:';
const DRY_RUN_SUCCESS_MARKER = 'Initial test run succeeded.';
const ESCAPE_CHAR_CODE = 27;
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(ESCAPE_CHAR_CODE)}\\[[0-9;]*m`, 'g');
const DRY_RUN_FAILURE_LINES = 40;
const STRYKER_LOG_LINE = /^\d{2}:\d{2}:\d{2} \(\d+\) /;
const EXIT_OK = 0;
const EXIT_BLIND = 1;
const EXIT_INFRA = 2;
const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const STRYKER_MAX_BUFFER_MIB = 64;
const STRYKER_MAX_BUFFER_BYTES = STRYKER_MAX_BUFFER_MIB * BYTES_PER_MIB;
const OUTPUT_TAIL_CHARS = 600;
const ARGV_OFFSET = 2;

export function testExecutionFailure(mutants: readonly MutationReportMutant[]): string | null {
  const blind = mutants.filter(
    (m) => m.status === SURVIVED && (m.coveredBy?.length ?? 0) > 0 && m.testsCompleted === 0,
  );
  return blind.length > 0
    ? `${blind.length} covered mutant(s) survived without a single test running: the runner filtered every test out, so survival proves nothing`
    : null;
}

export function scoreOf(report: MutationReport | undefined): number | null {
  const scoreable = Object.values(report?.files ?? {})
    .flatMap((file) => file.mutants ?? [])
    .filter((m) => SCOREABLE.has(m.status));
  if (scoreable.length === 0) return null;
  return (scoreable.filter((m) => DETECTED.has(m.status)).length / scoreable.length) * PERCENT;
}

export function assessReport(
  report: MutationReport | undefined,
  { breakThreshold = null, requireKillIn = null }: AssessOptions = {},
): Assessment {
  const mutants = Object.values(report?.files ?? {}).flatMap((file) => file.mutants ?? []);
  const scoreable = mutants.filter((m) => SCOREABLE.has(m.status));
  if (scoreable.length === 0) {
    return {
      ok: false,
      reason: 'the report has zero scoreable mutants: the runner executed nothing',
    };
  }
  const executionFailure = testExecutionFailure(scoreable);
  if (executionFailure) return { ok: false, reason: executionFailure };
  const killed = scoreable.filter((m) => DETECTED.has(m.status)).length;
  if (killed === 0) {
    return {
      ok: false,
      reason: `Stryker killed none of ${scoreable.length} scoreable mutants: the suite is not observing the mutation`,
    };
  }
  if (requireKillIn !== null) {
    const target = report?.files?.[requireKillIn]?.mutants ?? [];
    const killedInTarget = target.filter((m) => m.status === KILLED).length;
    if (killedInTarget === 0) {
      return {
        ok: false,
        reason: `no mutant of ${requireKillIn} was Killed by a failing assertion (${target.length} mutants there, ${killed} of ${scoreable.length} detected across the report): a Timeout or a kill in another file does not prove the runner observes the target`,
      };
    }
    return {
      ok: true,
      reason: `${killedInTarget} of ${target.length} mutants of ${requireKillIn} Killed`,
    };
  }
  const summary = `${killed} of ${scoreable.length} scoreable mutants killed`;
  if (typeof breakThreshold === 'number') {
    const score = (killed / scoreable.length) * PERCENT;
    if (score < breakThreshold) {
      return {
        ok: false,
        reason: `mutation score ${score.toFixed(SCORE_DIGITS)}% is below the ${breakThreshold}% break threshold (${summary})`,
      };
    }
  }
  return { ok: true, reason: summary };
}

export function canaryVerdict(
  reportText: string | null,
  runner: RunnerOutcome,
  target: string,
): CanaryResult {
  if (reportText === null) {
    return {
      code: EXIT_INFRA,
      message: `Stryker wrote no report (exit ${runner.status}): ${runner.output.slice(-OUTPUT_TAIL_CHARS)}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reportText);
  } catch (error) {
    return {
      code: EXIT_INFRA,
      message: `${target}: the report is corrupted: ${(error as Error).message}`,
    };
  }
  const files = (parsed as MutationReport | null)?.files;
  if (files === null || typeof files !== 'object' || Array.isArray(files)) {
    return { code: EXIT_INFRA, message: `${target}: the report has no files object` };
  }
  const verdict = assessReport(parsed as MutationReport, { requireKillIn: target });
  return { code: verdict.ok ? EXIT_OK : EXIT_BLIND, message: `${target}: ${verdict.reason}` };
}

export function dryRunVerdict(runner: RunnerOutcome): CanaryResult {
  const lines = runner.output.replace(ANSI_ESCAPE, '').split('\n');
  const start = lines.findIndex((line) => line.includes(DRY_RUN_FAILURE_MARKER));
  if (start !== -1) {
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => STRYKER_LOG_LINE.test(line));
    const failed = (end === -1 ? rest : rest.slice(0, end))
      .filter((line) => line.trim() !== '')
      .slice(0, DRY_RUN_FAILURE_LINES);
    return {
      code: EXIT_BLIND,
      message: `Stryker's initial test run fails, so the weekly mutation run would stop before it mutates anything:\n${failed.join('\n')}`,
    };
  }
  const success = lines.find((line) => line.includes(DRY_RUN_SUCCESS_MARKER));
  if (runner.status === 0 && success !== undefined) {
    return { code: EXIT_OK, message: success.slice(success.indexOf(DRY_RUN_SUCCESS_MARKER)) };
  }
  return {
    code: EXIT_INFRA,
    message: `Stryker's dry run did not finish (exit ${runner.status}): ${runner.output.slice(-OUTPUT_TAIL_CHARS)}`,
  };
}

export function runDryRun(): CanaryResult {
  try {
    const res = spawnSync('pnpm', DRY_RUN_ARGS, {
      encoding: 'utf8',
      maxBuffer: STRYKER_MAX_BUFFER_BYTES,
    });
    return dryRunVerdict({
      status: res.status,
      output: `${res.stdout ?? ''}\n${res.stderr ?? ''}`,
    });
  } finally {
    rmSync(STRYKER_TEMP_DIR, { recursive: true, force: true });
  }
}

export function runCanary(): CanaryResult {
  const dir = mkdtempSync(join(tmpdir(), 'stryker-canary-'));
  const reportPath = join(dir, 'report.json');
  try {
    const res = spawnSync('pnpm', ['exec', 'stryker', 'run', CANARY_CONFIG], {
      encoding: 'utf8',
      env: { ...process.env, [CANARY_REPORT_ENV]: reportPath },
      maxBuffer: STRYKER_MAX_BUFFER_BYTES,
    });
    return canaryVerdict(
      existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null,
      { status: res.status, output: res.stderr || res.stdout || '' },
      CANARY_FILE,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function main(
  argv: string[],
  { log = console.log, err = console.error }: MainOptions = {},
): number {
  const [arg] = argv;
  let result: CanaryResult;
  if (arg === '--canary') {
    result = runCanary();
  } else if (arg === '--dry-run') {
    result = runDryRun();
  } else if (arg) {
    try {
      const verdict = assessReport(JSON.parse(readFileSync(arg, 'utf8')) as MutationReport, {
        breakThreshold: strykerConfig.thresholds?.break,
      });
      result = { code: verdict.ok ? EXIT_OK : EXIT_BLIND, message: verdict.reason };
    } catch (error) {
      result = {
        code: EXIT_INFRA,
        message: `cannot read report ${arg}: ${(error as Error).message}`,
      };
    }
  } else {
    result = {
      code: EXIT_INFRA,
      message: 'usage: check-mutation-kills.ts --canary | --dry-run | <report.json>',
    };
  }
  if (result.code === EXIT_OK) log(`[check-mutation-kills] OK: ${result.message}`);
  else
    err(
      `[check-mutation-kills] ${result.code === EXIT_BLIND ? 'BLIND RUNNER' : 'INFRA'}: ${result.message}`,
    );
  return result.code;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
