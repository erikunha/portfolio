import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { listFiles } from '@/scripts/lib/walk';
import { parseVitestListing } from '../helpers/vitest-listing';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const ROOT = process.cwd();
const VITEST_BIN = join(ROOT, 'node_modules/vitest/vitest.mjs');
const SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.next',
  '.claude',
  '.worktrees',
  '.stryker-tmp',
  '.git',
  'coverage',
]);
const TEST_NAMED = /\.test\.[cm]?[jt]sx?$/;
const BROWSER_RUNNER_DIRS = /(^|\/)tests\/(?:a11y|e2e|visual)\//;
const REDIS_TEST = /\.redis\.test\.ts$/;
const PROJECT_SCRIPT = /--project ([\w-]+)/g;
const DOM_TS_FILE = /\.dom\.test\.ts$/;
const POLICY_PATH = /^(?:__tests__\/(?:meta|ci)\/|scripts\/__tests__\/)/;

function listCollected(): Map<string, string[]> {
  const run = spawnSync(process.execPath, [VITEST_BIN, 'list', '--filesOnly'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GITHUB_ACTIONS: '', UNIT_SHARD: '' },
  });
  if (run.status !== 0) throw new Error(`vitest list failed with ${run.status}: ${run.stderr}`);
  return parseVitestListing(run.stdout);
}

function testFilesOnDisk(): string[] {
  return listFiles(ROOT, { include: TEST_NAMED, skipDirs: SKIP_DIRS }).filter(
    (file) => !BROWSER_RUNNER_DIRS.test(file) && !REDIS_TEST.test(file),
  );
}

function scriptProjects(): string[] {
  const scripts = (
    JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    }
  ).scripts;
  return Object.values(scripts).flatMap((command) =>
    [...command.matchAll(PROJECT_SCRIPT)].map((match) => match[1] ?? ''),
  );
}

describe('parseVitestListing', () => {
  it('groups the listed files by project', () => {
    const listing = parseVitestListing('[dom] a.test.tsx\n[node] b.test.ts\n[node] c.test.ts\n');
    expect([...listing]).toEqual([
      ['dom', ['a.test.tsx']],
      ['node', ['b.test.ts', 'c.test.ts']],
    ]);
  });

  it.each([[''], ['No test files found'], ['\n\n']])(
    'refuses output without a file (%j)',
    (out) => {
      expect(() => parseVitestListing(out)).toThrow(/printed no project file/);
    },
  );
});

describe('the Vitest projects partition the test files', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  let collected = new Map<string, string[]>();
  let listed: string[] = [];

  beforeAll(() => {
    collected = listCollected();
    listed = [...collected.values()].flat();
  });

  it('collects every test file on disk', () => {
    const onDisk = testFilesOnDisk();
    expect(onDisk.filter((file) => !listed.includes(file))).toEqual([]);
    expect(listed.filter((file) => !onDisk.includes(file))).toEqual([]);
  });

  it('collects every file in exactly one project', () => {
    const counts = new Map<string, number>();
    for (const file of listed) counts.set(file, (counts.get(file) ?? 0) + 1);
    expect([...counts].filter(([, count]) => count !== 1).map(([file]) => file)).toEqual([]);
  });

  it('runs every tsx and .dom.test.ts file in unit-dom, the repo policy tests in policy and the rest in unit-node', () => {
    const dom = collected.get('unit-dom') ?? [];
    const node = collected.get('unit-node') ?? [];
    const policy = collected.get('policy') ?? [];
    const needsDom = (file: string): boolean => file.endsWith('.tsx') || DOM_TS_FILE.test(file);
    expect(dom.filter((file) => !needsDom(file))).toEqual([]);
    expect([...node, ...policy].filter(needsDom)).toEqual([]);
    expect(policy.filter((file) => !POLICY_PATH.test(file))).toEqual([]);
    expect(node.filter((file) => POLICY_PATH.test(file))).toEqual([]);
  });

  it('keeps the Redis tests out of the default run', () => {
    expect(listed.filter((file) => REDIS_TEST.test(file))).toEqual([]);
  });

  it('gives every project a package script selects at least one file', () => {
    const named = scriptProjects();
    expect(named.length).toBeGreaterThan(0);
    for (const project of named) {
      expect(collected.get(project)?.length ?? 0, `${project} selects no file`).toBeGreaterThan(0);
    }
  });
});
