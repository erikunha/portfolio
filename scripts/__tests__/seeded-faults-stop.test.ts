import { spawn } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  errors,
  FILE,
  fails,
  fault,
  listFile,
  out,
  passes,
  readResult,
  recorded,
  repo,
  resultPath,
  root,
  SOURCE,
  SUBPROCESS_TEST_TIMEOUT_MS,
  scopeFile,
  setUpSeededRepo,
  source,
  write,
} from '@/__tests__/helpers/seeded-faults-repo';
import { main, type RunOutcome } from '@/scripts/gates/seeded-faults';

const MARKER_WAIT_MS = 30_000;
const MARKER_POLL_MS = 50;
const TSX_LOADER = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href;
const SCRIPT = resolve('scripts/gates/seeded-faults.ts');

setUpSeededRepo();

const DEADLINE_TEST_TIMEOUT_MS = 30_000;
const CLEAN_RUN_DEADLINE_MS = 10_000;
const SHORT_DEADLINE_MS = 300;
const PROCESS_DEADLINE_MS = 5_000;
const SLOW_CLEAN_RUN_MS = 400;
const SLOW_FAULTED_RUN_MS = 800;
const STOPPED: RunOutcome = { status: null, signal: 'SIGKILL', output: '' };
const IDLE_LIFE_MS = 2 * DEADLINE_TEST_TIMEOUT_MS;
const IDLE_SCRIPT = `setTimeout(() => {}, ${IDLE_LIFE_MS});`;
const CHILD_IN_ITS_OWN_GROUP = [
  `const child = spawn(process.execPath, ['-e', '${IDLE_SCRIPT}'], { detached: true, stdio: 'inherit' });`,
  'child.unref();',
  'const childPid = child.pid;',
].join('\n');
const STARTER_THAT_EXITS = [
  `const child = require("node:child_process").spawn(process.execPath, ["-e", "${IDLE_SCRIPT}"], { stdio: "ignore" });`,
  'child.unref();',
  'process.stdout.write(String(child.pid));',
].join(' ');
const CHILD_WHOSE_PARENT_EXITED = `const childPid = Number(execFileSync(process.execPath, ['-e', '${STARTER_THAT_EXITS}']));`;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('seeded faults deadline', { timeout: DEADLINE_TEST_TIMEOUT_MS }, () => {
  const limited = (options?: Parameters<typeof main>[1], floorMs = SHORT_DEADLINE_MS) =>
    main([listFile([fault()]), scopeFile(), resultPath()], {
      cwd: repo,
      log: (line) => out.push(line),
      err: (line) => errors.push(line),
      deadlines: { cleanRunMs: CLEAN_RUN_DEADLINE_MS, faultedFloorMs: floorMs },
      ...options,
    });

  const hangs = (stopped: AbortSignal): Promise<RunOutcome> =>
    new Promise((done) => stopped.addEventListener('abort', () => done(STOPPED), { once: true }));

  function expectNoResult(line: string): void {
    expect(errors).toEqual([line]);
    expect(existsSync(resultPath())).toBe(false);
    expect(source()).toBe(SOURCE);
  }

  it('does not measure a fault whose run is still going at the deadline', async () => {
    const code = await limited({
      run: async (_targets, stopped) => (source() === SOURCE ? passes : hangs(stopped)),
    });
    expect(code).toBe(2);
    expectNoResult(
      'seeded-faults: F1: not measured, still running at the 1 s deadline, stopped, run again',
    );
  });

  it('gives the run without a fault its own deadline', async () => {
    const code = await limited({
      run: (_targets, stopped) => hangs(stopped),
      deadlines: { cleanRunMs: SHORT_DEADLINE_MS, faultedFloorMs: SHORT_DEADLINE_MS },
    });
    expect(code).toBe(2);
    expectNoResult(
      'seeded-faults: baseline: not measured, still running at the 1 s deadline, stopped, run again',
    );
  });

  it('gives a faulted run more time when the run without a fault is slow', async () => {
    const code = await limited({
      run: async () => {
        const faulted = source() !== SOURCE;
        await sleep(faulted ? SLOW_FAULTED_RUN_MS : SLOW_CLEAN_RUN_MS);
        return faulted ? fails : passes;
      },
    });
    expect({ code, errors }).toEqual({ code: 0, errors: [] });
    expect(readResult()).toEqual(recorded({ F1: 'caught' }));
  });

  it.each([
    [
      'still has a child in its own process group',
      CHILD_IN_ITS_OWN_GROUP,
      IDLE_SCRIPT,
      [false, false],
      true,
    ],
    [
      'left a child that holds its output',
      CHILD_IN_ITS_OWN_GROUP,
      'process.exit(0);',
      [false, true],
      false,
    ],
    [
      'has a child whose parent already exited',
      CHILD_WHOSE_PARENT_EXITED,
      IDLE_SCRIPT,
      [false, false],
      true,
    ],
  ])('ends a test run that %s', async (_case, startChild, afterwards, survivors, runnerStays) => {
    const pids = join(root, 'pids.json');
    write(
      'bin/pnpm',
      [
        `#!${process.execPath}`,
        "const { execFileSync, spawn } = require('node:child_process');",
        "const { readFileSync, writeFileSync } = require('node:fs');",
        `if (!readFileSync('${FILE}', 'utf8').includes("first = ''")) {`,
        `  writeFileSync(process.env.SEEDED_FAULTS_REPORT, '${JSON.stringify(passes.report)}');`,
        '  process.exit(0);',
        '}',
        startChild,
        `writeFileSync('${pids}', JSON.stringify([process.pid, childPid]));`,
        afterwards,
        '',
      ].join('\n'),
    );
    chmodSync(join(root, 'bin/pnpm'), 0o755);
    vi.stubEnv('PATH', `${join(root, 'bin')}${delimiter}${process.env.PATH}`);
    let started: number[] = [];
    const asked: number[] = [];
    const polls: NodeJS.Timeout[] = [];
    const inPlace = (): boolean => {
      if (!existsSync(pids) || !readFileSync(pids, 'utf8').endsWith(']')) return false;
      started = JSON.parse(readFileSync(pids, 'utf8')) as number[];
      const [runner = 0] = started;
      return alive(runner) === runnerStays;
    };
    const expiresOnceInPlace = (limitMs: number): AbortSignal => {
      asked.push(limitMs);
      const expired = new AbortController();
      polls.push(
        setInterval(() => {
          if (inPlace()) expired.abort();
        }, MARKER_POLL_MS),
      );
      return expired.signal;
    };
    onTestFinished(() => {
      for (const poll of polls) clearInterval(poll);
      for (const pid of started.filter(alive)) process.kill(pid, 'SIGKILL');
    });
    try {
      const code = await limited({ deadline: expiresOnceInPlace }, PROCESS_DEADLINE_MS);
      expect(asked).toEqual([CLEAN_RUN_DEADLINE_MS, PROCESS_DEADLINE_MS]);
      started = JSON.parse(readFileSync(pids, 'utf8')) as number[];
      expect(code).toBe(2);
      expectNoResult(
        'seeded-faults: F1: not measured, still running at the 5 s deadline, stopped, run again',
      );
      await vi.waitFor(() => expect(started.map(alive)).toEqual(survivors));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('seeded faults command', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  function command(onFault: string) {
    const bin = join(root, 'bin');
    const calls = join(root, 'calls.log');
    const marker = join(root, 'faulted');
    write(
      'bin/pnpm',
      [
        '#!/bin/sh',
        `printf '%s\\n' "$*" >> '${calls}'`,
        `if grep -q "first = ''" ${FILE}; then : > '${marker}'; ${onFault}; fi`,
        `printf '%s' '${JSON.stringify(passes.report)}' > "$SEEDED_FAULTS_REPORT"`,
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(join(bin, 'pnpm'), 0o755);
    const child = spawn(
      process.execPath,
      ['--import', TSX_LOADER, SCRIPT, listFile([fault()]), scopeFile(), resultPath()],
      {
        cwd: repo,
        detached: true,
        env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
      },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const closed = new Promise<{ code: number | null; stdout: string; stderr: string }>((done) => {
      child.on('close', (code) => done({ code, stdout, stderr }));
    });
    return { child, closed, calls, marker };
  }

  it('runs the related tests and fails a run that finds none', async () => {
    const { closed, calls } = command(
      `printf '%s' '${JSON.stringify(fails.report)}' > "$SEEDED_FAULTS_REPORT"; exit 1`,
    );
    expect(await closed).toMatchObject({ code: 0, stdout: 'ran: 1 faults, 1 caught, 0 missed:\n' });
    const call = `exec vitest related --run --testTimeout=30000 --passWithNoTests=false --reporter=${SCRIPT} ${FILE}`;
    expect(readFileSync(calls, 'utf8')).toBe(`${call}\n`.repeat(4));
    expect(source()).toBe(SOURCE);
  });

  it.each([
    ['kill -KILL $$', 'SIGKILL'],
    ['exit 137', 'exit 137'],
  ])('never counts a stopped test run as caught after %s', async (onFault, reason) => {
    const { closed } = command(onFault);
    const result = await closed;
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(
      `seeded-faults: F1: not measured, test run stopped by ${reason}, run again`,
    );
    expect(source()).toBe(SOURCE);
    expect(existsSync(resultPath())).toBe(false);
  });

  it.each([
    ['SIGINT', 'group', 2],
    ['SIGTERM', 'group', 2],
    ['SIGTERM', 'process', 2],
    ['SIGHUP', 'group', 2],
  ] as const)('restores the file on %s to the %s', async (signal, target, code) => {
    const { child, closed, marker } = command('exec sleep 30');
    await vi.waitFor(() => expect(existsSync(marker)).toBe(true), {
      timeout: MARKER_WAIT_MS,
      interval: MARKER_POLL_MS,
    });
    expect(source()).not.toBe(SOURCE);
    process.kill(target === 'group' ? -Number(child.pid) : Number(child.pid), signal);
    const result = await closed;
    expect(source()).toBe(SOURCE);
    expect(result.code).toBe(code);
    expect(result.stderr).toContain(`seeded-faults: interrupted, restored ${FILE}`);
    expect(existsSync(resultPath())).toBe(false);
  });
});
