import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exitCode, killGroup, runStages, type StageResult } from '../ci/ci-full-run';
import {
  commandText,
  STAGES,
  type Stage,
  type StageContext,
  semgrepVersionProblem,
} from '../ci/ci-full-stages';
import { parseWorkflow } from '../ci/ci-workflow';

const ROOT = process.cwd();
const NODE = process.execPath;
const FIXTURE = join(ROOT, 'scripts/__tests__/fixtures/ci-full-sigterm-ignorer.ts');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const POLL_MS = 25;
const DEAD_WITHIN_MS = 2000;
const STAGE_TIMEOUT_MS = 5000;
const READY_TIMEOUT_MS = 10_000;
const KILL_GRACE_MS = 500;
const CTX: StageContext = {
  root: ROOT,
  base: 'origin/main',
  port: 4321,
  origin: 'http://localhost:4321',
  workDir: '/tmp/ci-full-test',
};
const OPTIONS = {
  keepGoing: false,
  readyTimeoutMs: READY_TIMEOUT_MS,
  killGraceMs: KILL_GRACE_MS,
  log: () => undefined,
};

const dirs: string[] = [];
const spawned: number[] = [];

const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-full-fixes-'));
  dirs.push(dir);
  return dir;
};

const stage = (id: string): Stage => {
  const found = STAGES.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no stage ${id}`);
  return found;
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function waitUntil(check: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return check();
}

const pidsOf = (file: string): number[] =>
  existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : [];

function git(dir: string, ...args: string[]): void {
  spawnSync(
    'git',
    [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    { cwd: dir, encoding: 'utf8' },
  );
}

function repo(): string {
  const dir = join(scratch(), 'repo');
  mkdirSync(dir);
  git(dir, 'init', '--quiet');
  writeFileSync(join(dir, '.gitignore'), '.next\n');
  writeFileSync(join(dir, 'tracked.ts'), 'export {};\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '--quiet', '-m', 'init');
  return dir;
}

afterEach(() => {
  for (const pid of spawned.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL');
      // biome-ignore lint/suspicious/noEmptyBlockStatements: kill throws for a process that already exited, and the cleanup only needs it gone
    } catch {}
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const verdicts = (results: StageResult[]) =>
  Object.fromEntries(results.map((result) => [result.id, result.verdict]));

const STOPPED_RUNNER_TIMEOUT_MS = 30_000;
const STOPPED_RUNNER_WAIT_MS = 10_000;
const ORPHAN_MS = 30_000;
const RUNNER_MODULE = join(import.meta.dirname, '../ci/ci-full-run.ts');
const TSX_LOADER = import.meta.resolve('tsx');

describe('gitleaks scans what the CI job scans', () => {
  const ci = parseWorkflow(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'));
  const scanRun =
    (ci.jobs.gitleaks?.steps ?? []).find((step) => step.name?.startsWith('Scan the history'))
      ?.run ?? '';
  const flagValue = (flag: string): string | undefined =>
    new RegExp(`${flag}[= ]"?([^"\\s\\\\][^"\\\\\\n]*?)"?(?:\\s*\\\\|\\s*$)`, 'm').exec(
      scanRun,
    )?.[1];

  it('reads the scan flags out of ci.yml', () => {
    expect(flagValue('--log-opts')).toBe('--full-history HEAD');
    expect(flagValue('--config')).toBe('.gitleaks.toml');
  });

  it('scans the full history reachable from HEAD with the same config, whatever the base', () => {
    const args = stage('gitleaks').command({ ...CTX, base: 'origin/some-other-base' }).args;
    expect(args).toContain(`--log-opts=${flagValue('--log-opts')}`);
    expect(args.join(' ')).toContain(`--config ${flagValue('--config')}`);
    expect(args.join(' ')).not.toContain('some-other-base');
  });

  it('runs the fixture self-test before the scan, with the binary it needs', () => {
    const ids = STAGES.map((candidate) => candidate.id);
    const selfTest = stage('gitleaks-selftest');
    expect(commandText(selfTest.command(CTX))).toBe(
      'pnpm exec tsx scripts/gates/check-gitleaks-fixture.ts',
    );
    expect(selfTest.requires).toBe('gitleaks');
    expect(ids.indexOf('gitleaks-selftest')).toBeLessThan(ids.indexOf('gitleaks'));
  });

  it('keeps every fake token still in the published history allowlisted by value', () => {
    const config = parseToml(readFileSync(join(ROOT, '.gitleaks.toml'), 'utf8')) as {
      allowlists?: { regexes?: string[]; paths?: string[] }[];
    };
    const regexes = (config.allowlists ?? []).flatMap((entry) => entry.regexes ?? []);
    const historyTokens = ['ghp', 'ghs', 'gho', 'ghu', 'ghr'].map(
      (prefix) => `${prefix}_AbCdEf0123456789012345`,
    );
    for (const token of historyTokens) {
      expect(
        regexes.some((pattern) => new RegExp(pattern).test(token)),
        `${token} is in the history; a full-history scan reports it unless a value allowlist names it`,
      ).toBe(true);
    }
    expect((config.allowlists ?? []).filter((entry) => entry.paths !== undefined)).toEqual([]);
  });
});

describe('a descendant that ignores SIGTERM does not outlive its stage', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const ignorer = (pidFile: string) => ({
    file: NODE,
    args: [FIXTURE, 'parent', pidFile],
  });

  it('kills it when the stage serving it ends', async () => {
    const root = repo();
    const pidFile = join(scratch(), 'child.pid');
    mkdirSync(join(root, '.next'));
    writeFileSync(join(root, '.next/BUILD_ID'), 'b1');
    const build: Stage = {
      id: 'build',
      title: 'build',
      jobs: [],
      mirrors: [],
      steps: [],
      produces: 'build',
      command: () => ({ file: NODE, args: ['-e', ''] }),
    };
    const served: Stage = {
      id: 'served',
      title: 'served',
      jobs: [],
      mirrors: [],
      steps: [],
      server: true,
      command: () => ({ file: NODE, args: ['-e', ''] }),
    };
    const results = await runStages({
      ...OPTIONS,
      root,
      base: 'HEAD',
      server: { command: ignorer(pidFile), portEnv: 'PORT' },
      stages: [build, served],
    });
    spawned.push(...pidsOf(pidFile));
    expect(verdicts(results)).toEqual({ build: 'passed', served: 'passed' });
    const [orphan] = pidsOf(pidFile);
    expect(orphan, 'the fixture child recorded its pid').toBeGreaterThan(0);
    expect(await waitUntil(() => !alive(orphan ?? 0), DEAD_WITHIN_MS)).toBe(true);
  });

  it('kills it when the stage that timed out leaves it behind', async () => {
    const root = repo();
    const pidFile = join(scratch(), 'child.pid');
    const hung: Stage = {
      id: 'hung',
      title: 'hung',
      jobs: [],
      mirrors: [],
      steps: [],
      command: () => ignorer(pidFile),
    };
    const results = await runStages({
      ...OPTIONS,
      root,
      base: 'HEAD',
      stageTimeoutMs: STAGE_TIMEOUT_MS,
      server: { command: ignorer(pidFile), portEnv: 'PORT' },
      stages: [hung],
    });
    await waitUntil(() => pidsOf(pidFile).length > 0, DEAD_WITHIN_MS);
    spawned.push(...pidsOf(pidFile));
    expect(results[0]?.verdict).toBe('failed');
    expect(results[0]?.note).toContain('timed out');
    const [orphan] = pidsOf(pidFile);
    expect(orphan, 'the fixture child recorded its pid').toBeGreaterThan(0);
    expect(await waitUntil(() => !alive(orphan ?? 0), DEAD_WITHIN_MS)).toBe(true);
  });
});

describe('the design-system stage runs without CI even when the shell exports it', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('hands its command an environment with no CI', async () => {
    const root = repo();
    const out = join(scratch(), 'ci.txt');
    const real = stage('local-components-spec').command(CTX);
    const probe: Stage = {
      id: 'probe',
      title: 'probe',
      jobs: [],
      mirrors: [],
      steps: [],
      command: () => ({
        ...real,
        file: NODE,
        args: ['-e', `require('fs').writeFileSync(${JSON.stringify(out)}, String(process.env.CI))`],
      }),
    };
    vi.stubEnv('CI', 'true');
    await runStages({
      ...OPTIONS,
      root,
      base: 'HEAD',
      server: { command: { file: NODE, args: [] }, portEnv: 'PORT' },
      stages: [probe],
    });
    expect(readFileSync(out, 'utf8')).toBe('undefined');
  });
});

describe('semgrep: the blocking steps of the job run when the install matches the pin', () => {
  const PINNED = '1.185.0';

  it('has no problem when the installed version is the pinned one', () => {
    expect(semgrepVersionProblem('1.185.0', PINNED)).toBeUndefined();
  });

  it('names the installed and the pinned version when they differ', () => {
    const problem = semgrepVersionProblem('1.169.0', PINNED) ?? '';
    expect(problem).toContain('1.169.0');
    expect(problem).toContain(PINNED);
  });

  it('says so when the installed version cannot be read', () => {
    expect(semgrepVersionProblem(undefined, PINNED)).toContain(PINNED);
  });

  it('says so when the pin cannot be read', () => {
    expect(semgrepVersionProblem('1.185.0', undefined)).toContain('pin');
  });

  it('runs the self-test and the false-positive baseline on the pinned semgrep', () => {
    expect(commandText(stage('semgrep-selftest').command(CTX))).toBe(
      'node scripts/gates/check-semgrep-fixture.ts',
    );
    expect(commandText(stage('semgrep-fp-baseline').command(CTX))).toBe(
      'node scripts/gates/measure-semgrep-fp.ts',
    );
    expect(stage('semgrep-selftest').requires).toBeUndefined();
    expect(stage('semgrep-fp-baseline').requires).toBeUndefined();
  });

  it('runs the findings-against-baseline gate on the pinned semgrep, with the SARIF CI uploads', () => {
    expect(commandText(stage('semgrep-baseline').command(CTX))).toBe(
      'node scripts/gates/check-semgrep-baseline.ts --sarif semgrep.sarif',
    );
    expect(stage('semgrep-baseline').jobs).toEqual(['semgrep']);
    expect(stage('semgrep-baseline').requires).toBeUndefined();
  });

  it('reads the pin from ci.yml and reports a mismatch as the reason the stage is unavailable', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    const root = scratch();
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(join(root, '.github/workflows/ci.yml'), 'run: pip install semgrep==0.0.1\n');
    vi.stubEnv('PATH', scratch());
    const reason = stage('semgrep-selftest').unavailable?.({ ...CTX, root });
    vi.unstubAllEnvs();
    expect(reason).toContain('0.0.1');
  });

  it(
    'reports a stage that is unavailable as not-run with its reason, and the run is not verified',
    async () => {
      const root = repo();
      const out = join(scratch(), 'ran.txt');
      const results = await runStages({
        ...OPTIONS,
        root,
        base: 'HEAD',
        server: { command: { file: NODE, args: [] }, portEnv: 'PORT' },
        stages: [
          {
            id: 'gated',
            title: 'gated',
            jobs: [],
            mirrors: [],
            steps: [],
            unavailable: () => 'semgrep 1.169.0 is installed but CI pins 1.185.0',
            command: () => ({
              file: NODE,
              args: ['-e', `require('fs').writeFileSync(${JSON.stringify(out)}, 'ran')`],
            }),
          },
        ],
      });
      expect(results[0]?.verdict).toBe('not-run');
      expect(results[0]?.note).toBe('semgrep 1.169.0 is installed but CI pins 1.185.0');
      expect(existsSync(out)).toBe(false);
      expect(exitCode(results)).toBe(3);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('a runner that is stopped or killed', { timeout: STOPPED_RUNNER_TIMEOUT_MS }, () => {
  const alive = (pid: number): boolean => {
    const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
    const flags = state.stdout.trim();
    return flags !== '' && !flags.startsWith('Z');
  };

  const until = async (done: () => boolean): Promise<boolean> => {
    const deadline = Date.now() + STOPPED_RUNNER_WAIT_MS;
    while (!done() && Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, POLL_MS));
    }
    return done();
  };

  const HELPER_WARNING = 'a killed run may leave processes behind';
  const own = `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${ORPHAN_MS})'], { detached: true, stdio: 'ignore' })`;
  const idle = `setTimeout(() => {}, ${ORPHAN_MS})`;

  const harnessed = (source: (dir: string) => string) => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-full-stopped-'));
    const harness = join(dir, 'harness.mts');
    const pidsFile = join(dir, 'pids');
    writeFileSync(pidsFile, '');
    writeFileSync(
      harness,
      `import { spawnSync } from 'node:child_process';\nimport { appendFileSync } from 'node:fs';\nimport { startTracked } from ${JSON.stringify(RUNNER_MODULE)};\nconst options = { cwd: ${JSON.stringify(dir)}, env: {}, stdio: 'inherit' as const };\nconst node = ${JSON.stringify(NODE)};\nconst pidsFile = ${JSON.stringify(pidsFile)};\nconst closed = (child: ReturnType<typeof startTracked>) => new Promise((done) => child.on('close', done));\n${source(pidsFile)}\n`,
    );
    const runner = spawn(NODE, ['--import', TSX_LOADER, harness], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    runner.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const pids = () =>
      readFileSync(pidsFile, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number);
    const release = () => {
      runner.kill('SIGKILL');
      for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
      rmSync(dir, { recursive: true, force: true });
    };
    return { runner, pids, pidsFile, release, stderr: () => stderr };
  };

  const noted = (pidsFile: string, expression: string): string =>
    `require('node:fs').appendFileSync(${JSON.stringify(pidsFile)}, ${expression} + ' ')`;

  const sleeper = (pidsFile: string): string =>
    `const own = ${own}; ${noted(pidsFile, "process.pid + ' ' + own.pid")}; ${idle};`;

  it.concurrent('goes on and says so once when the helper cannot start', async () => {
    const run = harnessed(
      () =>
        `process.execPath = '/no/such/node';\nfor (const round of [1, 2]) await closed(startTracked(node, ['-e', ''], options));\nappendFileSync(pidsFile, '');\nprocess.stderr.write('reached the end');`,
    );
    try {
      expect(await until(() => run.runner.exitCode !== null)).toBe(true);
      expect(run.runner.exitCode).toBe(0);
      expect(run.stderr()).toContain('reached the end');
      expect(run.stderr().split(HELPER_WARNING)).toHaveLength(2);
    } finally {
      run.release();
    }
  });

  it.concurrent('replaces a helper that died and hands it the stages still running', async () => {
    const run = harnessed(
      (pidsFile) =>
        `const stage = ['-e', ${JSON.stringify(sleeper(pidsFile))}];\nstartTracked(node, stage, options);\nconst listing = spawnSync('ps', ['-ax', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' }).stdout.split('\\n');\nconst helper = listing.map((line) => line.trim().split(/\\s+/)).find((row) => Number(row[1]) === process.pid && row.join(' ').includes('ci-full-reaper'));\nprocess.kill(Number(helper?.[0]), 'SIGKILL');\nawait new Promise((done) => setTimeout(done, 500));\nstartTracked(node, stage, options);`,
    );
    try {
      expect(await until(() => run.pids().length === 4)).toBe(true);
      run.runner.kill('SIGKILL');
      expect(await until(() => !run.pids().some(alive))).toBe(true);
    } finally {
      run.release();
    }
  });

  it.concurrent('takes a stage off the helper list when it ends, on its own or by the time limit', async () => {
    const run = harnessed((pidsFile) => {
      const sent = `${pidsFile}.sent`;
      const tap = `${pidsFile}.sh`;
      return `import { chmodSync, writeFileSync } from 'node:fs';\nimport { runStages } from ${JSON.stringify(RUNNER_MODULE)};\nwriteFileSync(${JSON.stringify(tap)}, '#!/bin/sh\\ntee -a ${sent} | ' + JSON.stringify(node) + ' "$@"\\n');\nchmodSync(${JSON.stringify(tap)}, 0o755);\nprocess.execPath = ${JSON.stringify(tap)};\nconst ended = startTracked(node, ['-e', ''], options);\nawait closed(ended);\nlet slow = 0;\nawait runStages({ stages: [{ id: 'slow', title: 'slow', jobs: [], mirrors: [], steps: [], command: () => ({ file: node, args: ['-e', ${JSON.stringify(`require('node:fs').writeFileSync(${JSON.stringify(`${pidsFile}.slow`)}, String(process.pid)); ${idle}`)}] }) }], root: options.cwd, base: 'HEAD', keepGoing: false, stageTimeoutMs: 1000, server: { command: { file: 'false', args: [] }, portEnv: 'PORT' }, log: () => undefined });\nappendFileSync(pidsFile, String(ended.pid));\nsetTimeout(() => {}, ${ORPHAN_MS});`;
    });
    try {
      expect(await until(() => run.pids().length === 1)).toBe(true);
      const read = (suffix: string): string => readFileSync(`${run.pidsFile}${suffix}`, 'utf8');
      const lines = () => read('.sent').split('\n');
      for (const pid of [run.pids()[0], Number(read('.slow'))]) {
        expect(await until(() => lines().includes(`-${pid}`))).toBe(true);
        expect(lines()).toContain(`+${pid}`);
      }
    } finally {
      run.release();
    }
  });

  it.concurrent('goes on when the process limit leaves the helper without a pipe', async () => {
    const run = harnessed(
      () =>
        `import { ChildProcess } from 'node:child_process';\nconst proto = ChildProcess.prototype as unknown as { spawn: (this: ChildProcess, spec: { args: string[] }) => unknown };\nconst real = proto.spawn;\nproto.spawn = function (spec) {\n  if (!spec.args.join(' ').includes('ci-full-reaper')) return real.call(this, spec);\n  process.nextTick(() => this.emit('error', new Error('spawn EMFILE')));\n  return undefined;\n};\nfor (const round of [1, 2]) await closed(startTracked(node, ['-e', ''], options));\nprocess.stderr.write('reached the end');`,
    );
    try {
      expect(await until(() => run.runner.exitCode !== null)).toBe(true);
      expect(run.stderr()).toContain('reached the end');
      expect(run.stderr().split(HELPER_WARNING)).toHaveLength(2);
    } finally {
      run.release();
    }
  });

  it.concurrent('ends what a finished stage left in its group, and the tree under it', async () => {
    const run = harnessed((pidsFile) => {
      const member = sleeper(pidsFile);
      const leader = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(member)}], { stdio: 'ignore' }).unref(); const wait = setInterval(() => { if (require('node:fs').readFileSync(${JSON.stringify(pidsFile)}, 'utf8').trim()) clearInterval(wait); }, ${POLL_MS});`;
      return `await closed(startTracked(node, ['-e', ${JSON.stringify(leader)}], options));\nsetTimeout(() => {}, ${ORPHAN_MS});`;
    });
    try {
      expect(await until(() => run.pids().length === 2)).toBe(true);
      expect(await until(() => !run.pids().some(alive))).toBe(true);
      expect(run.runner.exitCode).toBeNull();
    } finally {
      run.release();
    }
  });

  it.concurrent.each(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL'] as const)(
    'leaves no process of a stage alive after %s, one in its own group included',
    async (signalName) => {
      const dir = mkdtempSync(join(tmpdir(), 'ci-full-stopped-'));
      const pidsFile = join(dir, 'pids');
      const child = `const { spawn } = require('node:child_process'); const own = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${ORPHAN_MS})'], { detached: true, stdio: 'ignore' }); require('node:fs').writeFileSync(${JSON.stringify(pidsFile)}, process.pid + ' ' + own.pid); setTimeout(() => {}, ${ORPHAN_MS});`;
      const harness = join(dir, 'harness.mts');
      writeFileSync(
        harness,
        `import { startTracked } from ${JSON.stringify(RUNNER_MODULE)};\nstartTracked(process.execPath, ['-e', ${JSON.stringify(child)}], { cwd: ${JSON.stringify(dir)}, env: {}, stdio: 'inherit' });\n`,
      );
      const runner = spawn(process.execPath, ['--import', TSX_LOADER, harness], {
        stdio: 'ignore',
      });
      const written = () => existsSync(pidsFile) && readFileSync(pidsFile, 'utf8').includes(' ');
      expect(await until(written)).toBe(true);
      const pids = readFileSync(pidsFile, 'utf8').split(' ').map(Number);
      try {
        runner.kill(signalName);
        expect(await until(() => !pids.some(alive))).toBe(true);
      } finally {
        for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe('the order a stage tree is signalled in', { timeout: STOPPED_RUNNER_TIMEOUT_MS }, () => {
  it('signals each process before its parent, so a cut short kill orphans none', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-full-order-'));
    const file = join(dir, 'pids');
    const note = `require('node:fs').appendFileSync(${JSON.stringify(file)}, process.pid + ' ');`;
    const nest = (inner: string, detached: boolean): string =>
      `${note} require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(inner)}], { stdio: 'ignore', detached: ${detached} }); setTimeout(() => {}, ${ORPHAN_MS});`;
    const tree = nest(nest(`${note} setTimeout(() => {}, ${ORPHAN_MS});`, true), false);
    const leader = spawn(NODE, ['-e', tree], { detached: true, stdio: 'ignore' });
    const written = () =>
      existsSync(file) ? readFileSync(file, 'utf8').trim().split(' ').map(Number) : [];
    try {
      await vi.waitFor(() => expect(written()).toHaveLength(3), { timeout: 10_000 });
      const [first, second, third] = written();
      const kill = vi.spyOn(process, 'kill');
      killGroup(leader, 'SIGKILL');
      const order = kill.mock.calls.map(([pid]) => pid);
      kill.mockRestore();
      expect(order.indexOf(third as number)).toBeLessThan(order.indexOf(second as number));
      expect(order.indexOf(second as number)).toBeLessThan(order.indexOf(-(first as number)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
