#!/usr/bin/env tsx
import { execFileSync, spawnSync } from 'node:child_process';
import {
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isMain } from '../lib/is-main';
import { GATES, type Gate } from './manifest';

const PACKAGE_FILE = 'package.json';
const MANIFEST_FILE = 'scripts/gates/manifest.ts';
const MODULES_DIR = 'node_modules';
const REDIS_CONFIG = 'vitest.redis.config.ts';
const REDIS_URL_ENV = 'REDIS_TEST_URL';
const DOES_NOTHING = 'true';
const PARTS_AROUND_ONE_MATCH = 2;
const JSON_INDENT = 2;
const SEGMENT_SEPARATOR = ' && ';
const PACKAGE_SCRIPT = /^pnpm ([\w:-]+)$/;
const BROWSER_SPEC = /\.spec\.ts$/;
const REDIS_TEST = /\.redis\.test\.ts$/;
const GIT_ENV = /^GIT_/;
const BYTES_PER_KIB = 1024;
const LIST_LIMIT_MIB = 64;
const LIST_LIMIT = LIST_LIMIT_MIB * BYTES_PER_KIB * BYTES_PER_KIB;
const EXIT = { OK: 0, FAILED: 1 } as const;

export interface Blinding {
  gate: string;
  label: string;
  fixture: string;
  file: string;
  content: string;
}

export interface LeftRow {
  gate: string;
  reason: string;
}

export interface Result {
  gate: string;
  label: string;
  fixture: string;
  verdict: 'caught' | 'stayed green' | 'failed unblinded';
}

export interface Tree {
  packageText: string;
  manifestText: string;
  redis: boolean;
}

function leftReason(gate: Gate, redis: boolean): string | undefined {
  if (!('fixture' in gate)) return gate.fixtureGap;
  if (BROWSER_SPEC.test(gate.fixture))
    return 'its fixture is a browser spec that the command itself runs';
  if (REDIS_TEST.test(gate.fixture) && !redis) return `its fixture needs ${REDIS_URL_ENV}`;
  return undefined;
}

function blindingsOf(gate: Gate, fixture: string, tree: Tree): Blinding[] {
  const manifest = JSON.parse(tree.packageText) as { scripts: Record<string, string> };
  const name = PACKAGE_SCRIPT.exec(gate.command)?.[1] ?? '';
  const line = manifest.scripts[name];
  if (line === undefined) {
    const quoted = `'${gate.command}'`;
    if (tree.manifestText.split(quoted).length !== PARTS_AROUND_ONE_MATCH) {
      throw new Error(`${gate.id}: ${MANIFEST_FILE} does not hold ${quoted} exactly once`);
    }
    const content = tree.manifestText.replace(quoted, () => `'${DOES_NOTHING}'`);
    return [{ gate: gate.id, label: gate.command, fixture, file: MANIFEST_FILE, content }];
  }
  const segments = line.split(SEGMENT_SEPARATOR);
  return segments.map((segment, blinded) => {
    const rest = segments.map((other, index) => (index === blinded ? DOES_NOTHING : other));
    const scripts = { ...manifest.scripts, [name]: rest.join(SEGMENT_SEPARATOR) };
    return {
      gate: gate.id,
      label: `${PACKAGE_FILE} ${name}: ${segment}`,
      fixture,
      file: PACKAGE_FILE,
      content: `${JSON.stringify({ ...manifest, scripts }, null, JSON_INDENT)}\n`,
    };
  });
}

export function plan(gates: readonly Gate[], tree: Tree) {
  const left: LeftRow[] = [];
  const blindings = gates.flatMap((gate) => {
    const reason = leftReason(gate, tree.redis);
    if (reason !== undefined) left.push({ gate: gate.id, reason });
    return reason === undefined && 'fixture' in gate ? blindingsOf(gate, gate.fixture, tree) : [];
  });
  return { blindings, left };
}

export function sweep(
  root: string,
  blindings: readonly Blinding[],
  passes: (fixture: string) => boolean,
): Result[] {
  const fixtures = [...new Set(blindings.map((blinding) => blinding.fixture))];
  const broken = new Set(fixtures.filter((fixture) => !passes(fixture)));
  return blindings.map(({ gate, label, fixture, file, content }) => {
    if (broken.has(fixture)) return { gate, label, fixture, verdict: 'failed unblinded' };
    const path = join(root, file);
    const original = readFileSync(path, 'utf8');
    try {
      writeFileSync(path, content);
      return { gate, label, fixture, verdict: passes(fixture) ? 'stayed green' : 'caught' };
    } finally {
      writeFileSync(path, original);
    }
  });
}

export function report(results: readonly Result[], left: readonly LeftRow[]) {
  const missed = results.filter((result) => result.verdict !== 'caught');
  const rows = new Set(results.map((result) => result.gate)).size;
  return {
    code: missed.length === 0 ? EXIT.OK : EXIT.FAILED,
    lines: [
      ...missed.map((miss) => `${miss.verdict}: ${miss.gate}, ${miss.label} (${miss.fixture})`),
      ...left.map((row) => `left: ${row.gate}, ${row.reason}`),
      `${rows} rows blinded in ${results.length} blindings, ${results.length - missed.length} caught, ${left.length} rows left`,
    ],
  };
}

function withoutGitIdentity(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !GIT_ENV.test(name)),
  ) as NodeJS.ProcessEnv;
}

export function scratchCopy(root: string, to: string): void {
  const env = withoutGitIdentity();
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: LIST_LIMIT,
  });
  const files = listed.split('\0').filter((file) => file !== '' && existsSync(join(root, file)));
  for (const file of files) {
    mkdirSync(dirname(join(to, file)), { recursive: true });
    cpSync(join(root, file), join(to, file), { verbatimSymlinks: true });
  }
  cpSync(join(root, MODULES_DIR), join(to, MODULES_DIR), {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, { cwd: to, env, input, stdio: ['pipe', 'ignore', 'pipe'] });
  git(['init', '-q']);
  git(['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], files.join('\0'));
  git([
    '-c',
    'user.name=sweep',
    '-c',
    'user.email=sweep@localhost',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '--no-verify',
    '-m',
    'chore(repo): copy',
  ]);
}

function vitestPasses(root: string, fixture: string): boolean {
  const config = REDIS_TEST.test(fixture) ? ['--config', REDIS_CONFIG] : [];
  const vitest = join(root, MODULES_DIR, 'vitest', 'vitest.mjs');
  const { status } = spawnSync(process.execPath, [vitest, 'run', ...config, fixture], {
    cwd: root,
    env: withoutGitIdentity(),
    stdio: 'ignore',
  });
  process.stdout.write('.');
  return status === 0;
}

function main(root: string): number {
  const copy = mkdtempSync(join(tmpdir(), 'blind-fixtures-'));
  try {
    scratchCopy(root, copy);
    const { blindings, left } = plan(GATES, {
      packageText: readFileSync(join(copy, PACKAGE_FILE), 'utf8'),
      manifestText: readFileSync(join(copy, MANIFEST_FILE), 'utf8'),
      redis: Boolean(process.env[REDIS_URL_ENV]),
    });
    const results = sweep(copy, blindings, (fixture) => vitestPasses(copy, fixture));
    const { code, lines } = report(results, left);
    process.stdout.write(`\n${lines.join('\n')}\n`);
    return code;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) process.exit(main(process.cwd()));
