import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHeavyLock } from '../lib/machine-lock';
import { DOCKER, sweepOrphanContainers } from './ci-full-linux';
import { EXIT, exitCode, parseArgs, renderTable, runStages } from './ci-full-run';
import {
  commandText,
  hasBinary,
  LINUX_NOT_RUN,
  LINUX_STAGE_PREFIX,
  linuxStages,
  NOT_RUN,
  SERVER,
  STAGES,
  type Stage,
} from './ci-full-stages';
import { parseWorkflow, workflowEnvFor } from './ci-workflow';

const HELP = `pnpm ci:full [--base <ref>] [--from <stage>] [--only <stages>] [--keep-going] [--fresh] [--list] [--linux[=gate|changed|all]]

Runs every check CI runs, one stage at a time, on this machine, and prints a table of
passed, failed and not-run stages with their durations.

  --base <ref>    commit range origin/main..HEAD for commitlint (default origin/main)
  --from <stage>  resume at a stage; the stages before it are reported not-run
  --only <stages> run only these stages, comma separated; the others are reported not-run
  --keep-going    continue after a failed stage (default: stop at the first failure)
  --fresh         ignore what failed last time and run in the declared order
  --list          print the stages and the declared not-run checks, run nothing
  --linux[=scope] add the Linux e2e stages: WebKit and Chromium in the CI Playwright image on Docker.
                  gate: the specs that failed on Linux before; changed (default for a bare --linux):
                  the gate plus the specs changed since the merge base; both run five projects.
                  all: every project of the CI e2e matrix, eight in all, each in full.
                  Needs Docker. Without --linux the Linux stages are declared not-run.

The first stage that runs takes a lock that every worktree of this user shares, and the run
keeps it to the end. HEAVY_LOCK_WAIT_SECONDS limits the wait (default 7200); past it the
stages are reported not-run.

After a red run, the failed stages run first, with the failed spec files of a Playwright
stage on this machine; a Linux stage runs whole. The build runs before them when one of
them reads .next. A row for failed files only reads partial, not passed. When they pass,
every other stage runs, and a stage that ran only its failed files runs again whole. No
stage pass is reused. The ci-local stage reuses static checks that passed on the same
content, unless --fresh is set.

Exit code: 0 every stage passed; 1 a stage failed; 2 bad arguments; 3 no failure, but a stage did not run.`;

const err = (line: string): void => {
  process.stderr.write(`${line}\n`);
};
const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const CI_WORKFLOW_FILE = '.github/workflows/ci.yml';

const loadWorkflow = (root: string) =>
  parseWorkflow(readFileSync(join(root, CI_WORKFLOW_FILE), 'utf8'));

function listStages(base: string, stages: readonly Stage[], notRun: typeof NOT_RUN): void {
  const workflow = loadWorkflow(process.cwd());
  out(`ci:full stages (base ${base}):`);
  for (const [index, stage] of stages.entries()) {
    const serves = stage.server === true ? ' [serves the build]' : '';
    const { env, notReproduced } = workflowEnvFor(workflow, stage.jobs);
    const context = {
      root: process.cwd(),
      base,
      port: null,
      origin: null,
      workDir: '<work-dir>',
      workflowEnv: env,
      listing: true,
    };
    out(`${String(index + 1).padStart(2)}. ${stage.id}  ${stage.title}${serves}`);
    out(`      ${commandText(stage.command(context))}`);
    const names = Object.keys(env);
    if (names.length > 0) out(`      workflow env: ${names.join(', ')}`);
    if (notReproduced.length > 0) out(`      not-reproduced: ${notReproduced.join(', ')}`);
  }
  out('');
  out('declared not-run:');
  for (const entry of notRun) out(`  not-run  ${entry.id}  ${entry.reason}`);
  out('');
  out('listing only: nothing was run, nothing was verified');
}

function baseExists(base: string): boolean {
  return spawnSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]).status === 0;
}

const heavyLock = createHeavyLock();
const claim = (id: string) => heavyLock(`ci:full ${id}`);

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) {
    out(HELP);
    return EXIT.OK;
  }
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(
      argv,
      [...STAGES, ...linuxStages('all')].map((stage) => stage.id),
    );
  } catch (error) {
    err(`ci-full: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.USAGE;
  }
  const stages = args.linux === undefined ? STAGES : [...STAGES, ...linuxStages(args.linux)];
  const named = [args.from, ...(args.only ?? [])];
  const needsLinux = named.find((id) => id?.startsWith(LINUX_STAGE_PREFIX) === true);
  if (args.linux === undefined && needsLinux !== undefined) {
    err(`ci-full: stage ${needsLinux} needs --linux`);
    return EXIT.USAGE;
  }
  const outsideScope = named.find((id) => id !== undefined && !stages.some((s) => s.id === id));
  if (outsideScope !== undefined) {
    err(`ci-full: stage ${outsideScope} needs --linux=all`);
    return EXIT.USAGE;
  }
  const notRun = args.linux === undefined ? [...NOT_RUN, LINUX_NOT_RUN] : NOT_RUN;
  if (args.list) {
    listStages(args.base, stages, notRun);
    return EXIT.OK;
  }
  if (!baseExists(args.base)) {
    err(`ci-full: base ${args.base} is not a commit git knows; fetch it or pass --base <ref>`);
    return EXIT.USAGE;
  }
  if (hasBinary(DOCKER)) sweepOrphanContainers();
  const results = await runStages({
    stages,
    root: process.cwd(),
    base: args.base,
    from: args.from,
    only: args.only,
    keepGoing: args.keepGoing,
    server: SERVER,
    claim,
    record: { fresh: args.fresh === true },
    workflow: loadWorkflow(process.cwd()),
    log: (line) => err(`[ci-full] ${line}`),
  });
  out(`\n${renderTable(results, notRun)}`);
  return exitCode(results);
}

main().then(
  (code) => process.exit(code),
  (error) => {
    err(`ci-full: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(EXIT.FAILED);
  },
);
