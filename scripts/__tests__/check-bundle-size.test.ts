import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-bundle-size.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const CHUNK_DIR_REL = '.next/static/chunks';
const BYTES_PER_KB = 1024;
const SIZE_SEARCH_LIMIT = 200;
const EMPTY_DIR_EXIT_CODE = 2;
const HEAVY_BUNDLE_BYTES = 230 * BYTES_PER_KB;
const ERROR_PAGE = Buffer.from(
  renderToStaticMarkup(
    createElement(GlobalErrorPage, { error: new Error('x'), retry: () => undefined }),
  ),
);
const ERROR_PAGE_TEXT = Buffer.from('ui-monospace, SFMono-Regular, Menlo, Consolas, monospace');
const MANIFEST_REL = '.next/diagnostics/route-bundle-stats.json';

let dir: string;

const run = (maxKb: number) =>
  spawnSync(TSX, [SCRIPT, '--max-client-kb', String(maxKb)], { cwd: dir, encoding: 'utf8' });

function bodyWithGzipBytes(target: number, text: Buffer): Buffer {
  let length = target - text.length;
  for (let attempt = 0; attempt < SIZE_SEARCH_LIMIT; attempt++) {
    const body = Buffer.concat([text, randomBytes(length)]);
    const actual = gzipSync(body).length;
    if (actual === target) return body;
    length += target - actual;
  }
  throw new Error(`no body with ${target} gzip bytes`);
}

function writeManifest(homeChunk: string) {
  const firstLoadChunkPaths = [`${CHUNK_DIR_REL}/${homeChunk}`];
  const routes = ['/', '/pt'].map((route) => ({ route, firstLoadChunkPaths }));
  writeFileSync(join(dir, MANIFEST_REL), JSON.stringify(routes));
}

function writeChunk(name: string, gzipTarget: number, given?: Buffer) {
  const first = !existsSync(join(dir, MANIFEST_REL));
  const body = given ?? bodyWithGzipBytes(gzipTarget, first ? ERROR_PAGE_TEXT : Buffer.alloc(0));
  writeFileSync(join(dir, CHUNK_DIR_REL, name), body);
  if (first) writeManifest(name);
  return body;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-size-'));
  mkdirSync(join(dir, CHUNK_DIR_REL), { recursive: true });
  mkdirSync(join(dir, '.next/server/app'), { recursive: true });
  mkdirSync(join(dir, '.next/diagnostics'), { recursive: true });
  writeFileSync(join(dir, '.next/server/app/page.js.nft.json'), '{"files":[]}');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('check-bundle-size.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when the exact gzip total is inside the cap and prints the exact bytes', () => {
    writeChunk('a.js', 1500);
    writeChunk('b.js', 1000);
    const res = run(3);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('2,500 B');
  });

  it('fails when a lazily loaded chunk pushes the total over the cap', () => {
    writeChunk('first-load.js', 2500);
    expect(run(4).status).toBe(0);
    writeChunk('lazy.js', 2000);
    const res = run(4);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('FAIL');
  });

  it('passes a light build and fails a heavy one through the gate command', () => {
    writeChunk('first-load.js', 2500);
    expect(runGate('bundle-check', { cwd: dir }).status).toBe(0);
    writeChunk('heavy.js', 0, randomBytes(HEAVY_BUNDLE_BYTES));
    const { status, output } = runGate('bundle-check', { cwd: dir });
    expect(status).toBe(1);
    expect(output).toContain('FAIL');
  });

  it('fails a chunk with a regex lookbehind, which Safari before 16.4 cannot parse', () => {
    writeChunk('startup.js', 500);
    for (const [name, source] of [
      ['behind.js', 'const a=/(?<=x)y/'],
      ['not-behind.js', 'const b=/(?<!x)y/'],
    ] as const) {
      writeChunk(name, 0, Buffer.from(source));
    }
    const res = run(220);
    expect(res.status).toBe(1);
    expect(res.stdout).toMatch(/FAIL +regex lookbehind in behind\.js, not-behind\.js/);
  });

  it('passes a chunk with a named group, which every supported browser parses', () => {
    writeChunk('startup.js', 500);
    writeChunk('named.js', 0, Buffer.from('const a=/(?<year>x)/'));
    expect(run(220).status).toBe(0);
  });

  it('counts identical copies of one chunk twice', () => {
    writeChunk('startup.js', 500);
    const body = writeChunk('copy-a.js', 2000);
    expect(run(4).status).toBe(0);
    writeChunk('copy-b.js', 2000, body);
    expect(run(4).status).toBe(1);
  });

  it('fails a total over the cap that per-chunk rounding to 0.1 KB would read as under it', () => {
    for (const name of ['a.js', 'b.js', 'c.js']) writeChunk(name, 342);
    const exact = 3 * 342;
    expect(exact).toBeGreaterThan(BYTES_PER_KB);
    expect(run(1).status).toBe(1);
  });

  it('passes a total under the cap that per-chunk rounding to 0.1 KB would read as over it', () => {
    for (const name of ['a.js', 'b.js', 'c.js', 'd.js', 'e.js']) writeChunk(name, 359);
    const exact = 5 * 359;
    expect(exact).toBeLessThan(1.8 * BYTES_PER_KB);
    expect(run(1.8).status).toBe(0);
  });

  it('exits 2 when the chunk directory holds no chunk: an empty build must not read as a pass', () => {
    const res = run(220);
    expect(res.status).toBe(EMPTY_DIR_EXIT_CODE);
    expect(res.stderr).toMatch(/no client chunks/i);
  });

  it('exits 2 when the chunk directory is missing', () => {
    rmSync(join(dir, '.next'), { recursive: true, force: true });
    const res = run(220);
    expect(res.status).toBe(EMPTY_DIR_EXIT_CODE);
    expect(res.stderr).toMatch(/did the build run/i);
  });

  it('ignores files that are not scripts', () => {
    writeChunk('a.js', 1000);
    writeFileSync(join(dir, CHUNK_DIR_REL, 'a.js.map'), randomBytes(5000));
    expect(run(2).status).toBe(0);
  });

  it('prints where the total goes: home first load, home on demand and outside home', () => {
    const islandReference = Buffer.from(`e.l("static/chunks/island.js")${ERROR_PAGE_TEXT}`);
    writeChunk('home.js', gzipSync(islandReference).length, islandReference);
    writeChunk('island.js', 1500);
    writeChunk('other.js', 1000);
    const res = run(220);
    const home = gzipSync(islandReference).length;
    expect(res.status).toBe(0);
    expect(res.stdout).toContain(`${(home + 2500).toLocaleString('en-US')} B`);
    expect(res.stdout).toMatch(new RegExp(`home first load +${home} B +\\(1 chunks\\)`));
    expect(res.stdout).toMatch(/home on demand +1,500 B +\(1 chunks\)/);
    expect(res.stdout).toMatch(/outside home +1,000 B +\(1 chunks\)/);
  });

  it('accepts the global error page in one chunk and fails it in a second one', () => {
    writeChunk('startup.js', 0, ERROR_PAGE);
    expect(run(220).status).toBe(0);
    writeChunk('second-root.js', 0, ERROR_PAGE);
    const res = run(220);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('global error page ships in 2 client chunks');
    expect(res.stdout).toContain('second-root.js');
  });

  it('fails a build whose chunks hold no global error page', () => {
    writeChunk('a.js', 0, randomBytes(BYTES_PER_KB));
    const res = run(220);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('global error page ships in 0 client chunks, expected 1');
  });

  it('shows an empty group as zero', () => {
    writeChunk('a.js', 1000);
    expect(run(220).stdout).toMatch(/outside home +0 B +\(0 chunks\)/);
  });

  it('prints the groups when the total is over the cap', () => {
    writeChunk('a.js', 2500);
    const res = run(2);
    expect(res.status).toBe(1);
    expect(res.stdout).toMatch(/home first load +2,500 B/);
  });

  it.each([
    ['missing', () => rmSync(join(dir, MANIFEST_REL))],
    ['not JSON', () => writeFileSync(join(dir, MANIFEST_REL), '{')],
    ['not a list', () => writeFileSync(join(dir, MANIFEST_REL), '{}')],
    ['out of step with the chunks', () => writeManifest('gone.js')],
  ])('exits 2 when the route manifest is %s', (_case, breakManifest) => {
    writeChunk('a.js', 1000);
    breakManifest();
    const res = run(220);
    expect(res.status).toBe(EMPTY_DIR_EXIT_CODE);
    expect(res.stderr).toMatch(/route manifest/i);
  });
});
