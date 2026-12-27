import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-bundle-size.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const CAP_BYTES = 6_000_000;
const OVER_CAP_EXIT_CODE = 1;
const READ_FAILURE_EXIT_CODE = 2;

let dir: string;

const run = () => spawnSync(TSX, [SCRIPT], { cwd: dir, encoding: 'utf8' });

function place(path: string, contents = ''): string {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, contents);
  return full;
}

function writeTrace(route: string, sizes: Record<string, number>): void {
  const trace = join(dir, '.next/server', `${route}.js.nft.json`);
  const files = Object.entries(sizes).map(([path, bytes]) => {
    const file = place(path);
    truncateSync(file, bytes);
    return relative(dirname(trace), file);
  });
  place(relative(dir, trace), JSON.stringify({ version: 1, files }));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-trace-'));
  const chunk = '.next/static/chunks/a.js';
  place(chunk, 'export const font = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";');
  place(
    '.next/diagnostics/route-bundle-stats.json',
    JSON.stringify(['/', '/pt'].map((route) => ({ route, firstLoadChunkPaths: [chunk] }))),
  );
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('server trace cap in the bundle gate', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes a route that traces exactly the cap and names it, its size and its files', () => {
    writeTrace('app/(en)/page', { 'small.js': 1000 });
    writeTrace('app/api/mcp/route', { 'dep/a.js': 4_000_000, 'dep/b.js': CAP_BYTES - 4_000_000 });
    const res = run();
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(
      /OK +largest server trace app\/api\/mcp\/route\.js: 6,000,000 B \(6\.0MB\) in 2 files .*2 traces read/,
    );
  });

  it('fails a route that traces one byte over the cap', () => {
    writeTrace('app/(en)/page', { 'dep/a.js': 4_000_000, 'dep/b.js': CAP_BYTES - 3_999_999 });
    writeTrace('app/api/mcp/route', { 'small.js': 1000 });
    const res = run();
    expect(res.status).toBe(OVER_CAP_EXIT_CODE);
    expect(res.stdout).toMatch(/FAIL +largest server trace app\/\(en\)\/page\.js: 6,000,001 B/);
    expect(res.stdout).toContain('turbopackIgnore');
  });

  it('holds a trace outside app/ to the same cap', () => {
    writeTrace('app/(en)/page', { 'small.js': 1000 });
    writeTrace('instrumentation', { 'huge.js': CAP_BYTES + 1 });
    const res = run();
    expect(res.status).toBe(OVER_CAP_EXIT_CODE);
    expect(res.stdout).toMatch(/FAIL +largest server trace instrumentation\.js:/);
  });

  it('exits 2 when the build left no server directory', () => {
    const res = run();
    expect(res.status).toBe(READ_FAILURE_EXIT_CODE);
    expect(res.stderr).toMatch(/could not read server traces/i);
  });

  it('exits 2 when no route has a trace, even if another trace exists', () => {
    writeTrace('instrumentation', { 'small.js': 1000 });
    place('.next/server/app/page.js');
    const res = run();
    expect(res.status).toBe(READ_FAILURE_EXIT_CODE);
    expect(res.stderr).toMatch(/no route trace/i);
  });

  it('exits 2 when a traced file cannot be measured', () => {
    writeTrace('app/(en)/page', { 'gone.js': 1000 });
    rmSync(join(dir, 'gone.js'));
    const res = run();
    expect(res.status).toBe(READ_FAILURE_EXIT_CODE);
    expect(res.stderr).toContain('gone.js');
  });
});
