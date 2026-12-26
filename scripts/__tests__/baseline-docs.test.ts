import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runGate, runLine, scriptLine } from '@/__tests__/helpers/gate-command';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import { renderClientBoundaries } from '../baseline/client-boundaries';
import { checkGeneratedDoc, DOC_NAMES, parseDocNames } from '../baseline/docs';
import { parseScanCounts, renderScanCounts } from '../baseline/gate-scopes';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const SCRIPT = join(process.cwd(), 'scripts/baseline/docs.ts');
const COUNTS_DOC = 'docs/generated/gate-scan-counts.md';
const BOUNDARIES_DOC = 'docs/generated/client-boundaries.md';
const TRACKED = 'content/tracked.ts';
const NULL_OBJECT_ID = '0'.repeat(40);
const MERGE_STAGES = [1, 2, 3];

const repos: string[] = [];

afterEach(() => {
  for (const repo of repos.splice(0)) rmSync(repo, { recursive: true, force: true });
});

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function git(root: string, args: string[], input?: string): string {
  return execFileSync('git', args, { cwd: root, env: hermeticEnv(), encoding: 'utf8', input });
}

function repoWithFloor(floor: number): string {
  const root = mkdtempSync(join(tmpdir(), 'baseline-docs-'));
  repos.push(root);
  git(root, ['init', '--quiet']);
  write(root, TRACKED, 'export const a = 1;\n');
  git(root, ['add', TRACKED]);
  write(root, COUNTS_DOC, renderScanCounts({ 'validate-content': floor }));
  return root;
}

function baselineDocs(root: string, args: string[]) {
  return spawnSync(TSX, [SCRIPT, ...args], { cwd: root, env: hermeticEnv(), encoding: 'utf8' });
}

const committedFloor = (root: string) =>
  parseScanCounts(readFileSync(join(root, COUNTS_DOC), 'utf8'))['validate-content'];

describe('checkGeneratedDoc', () => {
  const clients = renderClientBoundaries(['components/client/A.client.tsx']);

  it('passes a document that equals the fresh one', () => {
    expect(checkGeneratedDoc('client-boundaries', clients, clients)).toEqual([]);
    expect(checkGeneratedDoc('route-table', 'x\n', 'x\n')).toEqual([]);
  });

  it('fails a stale client boundary list and says how to regenerate it', () => {
    const fresh = renderClientBoundaries(['components/client/A.client.tsx', 'app/error.tsx']);
    const problems = checkGeneratedDoc('client-boundaries', clients, fresh);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('docs/generated/client-boundaries.md is stale');
    expect(problems[0]).toContain('pnpm regenerate');
  });

  it('fails a route table that no longer matches the build and names the command that reads it', () => {
    const problems = checkGeneratedDoc('route-table', 'old\n', 'new\n');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('pnpm baseline:docs');
    expect(problems[0]).not.toContain('pnpm regenerate');
  });

  it('fails a document that is missing', () => {
    const problems = checkGeneratedDoc('client-boundaries', undefined, clients);
    expect(problems[0]).toContain('missing');
    expect(problems[0]).toContain('pnpm regenerate');
  });

  it('accepts a scan count that grew, since the check only holds the floor', () => {
    const committed = renderScanCounts({ 'check-a': 10 });
    expect(
      checkGeneratedDoc('gate-scan-counts', committed, renderScanCounts({ 'check-a': 12 })),
    ).toEqual([]);
  });

  it('fails a scan count that fell below the committed one', () => {
    const committed = renderScanCounts({ 'check-a': 10 });
    const problems = checkGeneratedDoc(
      'gate-scan-counts',
      committed,
      renderScanCounts({ 'check-a': 9 }),
    );
    expect(problems).toEqual(['check-a scans 9 files, the committed count is 10']);
  });
});

describe('a committed floor that cannot be trusted', () => {
  const check = (committed: string, count: number) =>
    checkGeneratedDoc('gate-scan-counts', committed, renderScanCounts({ 'check-a': count }));

  it('fails on a merge conflict and holds the higher of the two counts', () => {
    const conflicted = [
      '<<<<<<< ours',
      '| `check-a` | 1200 |',
      '=======',
      '| `check-a` | 1100 |',
      '>>>>>>> theirs',
    ].join('\n');
    expect(check(conflicted, 1150)).toEqual([
      'the scan counts hold a merge conflict, run `pnpm regenerate`',
      'check-a scans 1150 files, the committed count is 1200',
    ]);
  });

  it('fails when a gate has no committed count', () => {
    expect(check(renderScanCounts({}), 5)).toEqual([
      'check-a has no committed count, run `pnpm regenerate`',
    ]);
  });
});

describe('parseDocNames', () => {
  it('returns every document when none is named', () => {
    expect(parseDocNames(undefined)).toEqual([...DOC_NAMES]);
  });

  it('returns the named documents in the order of the registry', () => {
    expect(parseDocNames('gate-scan-counts,client-boundaries')).toEqual([
      'client-boundaries',
      'gate-scan-counts',
    ]);
  });

  it('rejects a name it does not know', () => {
    expect(() => parseDocNames('route-table,nope')).toThrow(/nope/);
  });
});

describe('writing the gate scan counts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const LOST = 'validate-content scans 1 files, the committed count is 2';

  it('refuses to lower a floor, names the gate and leaves the document alone', () => {
    const root = repoWithFloor(2);
    const run = baselineDocs(root, ['--only', 'gate-scan-counts']);
    expect(run.status, run.stderr).toBe(1);
    expect(run.stderr).toContain(LOST);
    expect(run.stderr).toContain('--allow-lower');
    expect(committedFloor(root)).toBe(2);
  });

  it('lowers a floor when asked, and still names the gate that lost files', () => {
    const root = repoWithFloor(2);
    const run = baselineDocs(root, ['--only', 'gate-scan-counts', '--allow-lower']);
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain(LOST);
    expect(committedFloor(root)).toBe(1);
  });

  it('counts a conflicted path once and ignores a file git does not track', () => {
    const root = repoWithFloor(0);
    const blob = git(root, ['hash-object', '-w', TRACKED]).trim();
    const stages = MERGE_STAGES.map((stage) => `100644 ${blob} ${stage}\t${TRACKED}`);
    git(
      root,
      ['update-index', '--index-info'],
      `${[`0 ${NULL_OBJECT_ID}\t${TRACKED}`, ...stages].join('\n')}\n`,
    );
    write(root, 'content/stray.ts', 'export const b = 2;\n');
    const run = baselineDocs(root, ['--only', 'gate-scan-counts']);
    expect(run.status, run.stderr).toBe(0);
    expect(committedFloor(root)).toBe(1);
  });

  it('lists a new client component before it is staged', () => {
    const root = repoWithFloor(0);
    write(root, 'components/New.tsx', "'use client';\nexport const New = () => null;\n");
    const run = baselineDocs(root, ['--only', 'client-boundaries']);
    expect(run.status, run.stderr).toBe(0);
    // behavioral-test-allow: reads the document the script wrote in a temporary repository
    expect(readFileSync(join(root, BOUNDARIES_DOC), 'utf8')).toContain('components/New.tsx');
  });
});

describe('the commands the generated document gates run', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const regenerate = (root: string, only: string) =>
    runLine(scriptLine('baseline:docs'), { cwd: root, args: ['--only', only] });

  it('check:baseline-docs exits 1 on a stale client list, and 0 once it is fresh', () => {
    const root = repoWithFloor(0);
    const check = () => runGate('check:baseline-docs', { cwd: root });
    regenerate(root, 'client-boundaries');
    regenerate(root, 'gate-scan-counts');
    const fresh = check();
    write(root, 'components/New.tsx', "'use client';\nexport const New = () => null;\n");
    const stale = check();

    expect(fresh.status, fresh.output).toBe(0);
    expect(stale.output).toContain(`${BOUNDARIES_DOC} is stale`);
    expect(stale.status).toBe(1);
  });

  it('check:route-table exits 1 on a route the document lacks, and 0 once it is fresh', () => {
    const root = repoWithFloor(0);
    const build = (routes: Record<string, string>) => {
      write(root, '.next/BUILD_ID', 'seed');
      write(root, '.next/app-path-routes-manifest.json', JSON.stringify(routes));
      write(root, '.next/prerender-manifest.json', '{"routes":{},"dynamicRoutes":{}}');
    };
    const check = () => runGate('check:route-table', { cwd: root });
    build({ '/page': '/' });
    regenerate(root, 'route-table');
    const fresh = check();
    build({ '/page': '/', '/seeded/page': '/seeded' });
    const stale = check();

    expect(fresh.status, fresh.output).toBe(0);
    expect(stale.output).toContain('docs/generated/route-table.md is stale');
    expect(stale.status).toBe(1);
  });
});
