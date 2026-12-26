import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const SCRIPT = join(process.cwd(), 'scripts/gates/check-route-js.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const MANIFEST_REL = '.next/diagnostics/route-bundle-stats.json';
const CHUNK_DIR_REL = '.next/static/chunks';

let dir: string;

const run = () => spawnSync(TSX, [SCRIPT], { cwd: dir, encoding: 'utf8' });

// A chunk whose GZIPPED size is `kb`. Incompressible bytes, so gzip cannot shrink them below
// the payload, the gate measures gzipped bytes, and random data is the only way a fixture
// can pin that number instead of hoping the compressor cooperates.
function writeChunk(name: string, kb: number) {
  const target = kb * 1024;
  let body = Buffer.alloc(0);
  while (gzipSync(body).length < target) {
    body = Buffer.concat([
      body,
      Buffer.from(Array.from({ length: 4096 }, () => Math.floor(Math.random() * 256))),
    ]);
  }
  const rel = `${CHUNK_DIR_REL}/${name}`;
  writeFileSync(join(dir, rel), body);
  return rel;
}

function writeManifest(rows: unknown[]) {
  writeFileSync(join(dir, MANIFEST_REL), JSON.stringify(rows));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'route-js-'));
  mkdirSync(join(dir, '.next/diagnostics'), { recursive: true });
  mkdirSync(join(dir, CHUNK_DIR_REL), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('check-route-js.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails when the manifest is absent: a missing build must never read as a pass', () => {
    rmSync(join(dir, MANIFEST_REL), { force: true });
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/does not exist/i);
  });

  it('fails when the manifest lists no routes', () => {
    writeManifest([]);
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/no routes/i);
  });

  it('fails when the manifest names a chunk that is not on disk', () => {
    writeManifest([{ route: '/', firstLoadChunkPaths: ['.next/static/chunks/ghost.js'] }]);
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/not on disk/i);
  });

  it('passes a single route whose app-owned JS is inside the budget', () => {
    const framework = writeChunk('framework.js', 132);
    const app = writeChunk('app.js', 10);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, app] }]);
    const res = run();
    expect(res.stderr).toBe('');
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('132.6 KB gzipped');
    expect(res.stdout).toContain('under 165.4 KB total (32.8 KB of app-owned headroom');
  });

  it('passes a light route and fails a heavy one through the gate command', () => {
    const framework = writeChunk('framework.js', 132);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, writeChunk('app.js', 10)] }]);
    expect(runGate('route-js-check', { cwd: dir }).status).toBe(0);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, writeChunk('heavy.js', 50)] }]);
    const { status, output } = runGate('route-js-check', { cwd: dir });
    expect(status).toBe(1);
    expect(output).toContain('over the');
  });

  it('fails a SINGLE route that busts the budget: the intersection definition reported 0.0 KB and OK here', () => {
    const framework = writeChunk('framework.js', 132);
    const island = writeChunk('island.js', 50);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, island] }]);
    const res = run();
    expect(
      res.status,
      'with one route, defining framework as "chunks every route shares" makes the whole bundle framework, app-owned computes to 0, and the gate prints OK over an unmeasured budget. The floor must be a measured constant, not an intersection of sibling routes.',
    ).not.toBe(0);
    expect(res.stderr).toMatch(/over the 165\.4 KB budget/i);
    expect(
      res.stderr,
      'a failure must name the app-owned share, since that is the part the reader can act on',
    ).toMatch(/app-owned/i);
  });

  it('counts a chunk shared by EVERY route as app-owned, not framework', () => {
    const framework = writeChunk('framework.js', 132);
    const layoutIsland = writeChunk('layout-island.js', 50);
    writeManifest([
      { route: '/', firstLoadChunkPaths: [framework, layoutIsland] },
      { route: '/other', firstLoadChunkPaths: [framework, layoutIsland] },
    ]);
    const res = run();
    expect(
      res.status,
      'a client island moved into the root shell lands on every route. Classifying "on every route" as framework would exempt it from the budget, the exact code the budget exists to constrain.',
    ).not.toBe(0);
    expect(res.stderr).toMatch(/over the 165\.4 KB budget/i);
  });

  it('fails a route in the 165.4-174.9 KB band, where the retired app-owned threshold would not have fired', () => {
    const framework = writeChunk('framework.js', 132);
    const app = writeChunk('app.js', 37);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, app] }]);
    const res = run();
    expect(
      res.status,
      'The chunk writer rounds to 4 KB blocks, so nominal 132+37 measures about 172.1 KB total and 40.2 KB app-owned. This exceeds 165.4 KB while staying below both 175 KB and the retired 43 KB app-owned threshold.',
    ).not.toBe(0);
    expect(res.stderr).toMatch(/over the 165\.4 KB budget/i);
  });

  it('fails loudly when the framework-floor constant is stale rather than inflating app-owned', () => {
    const tiny = writeChunk('tiny.js', 128);
    writeManifest([{ route: '/', firstLoadChunkPaths: [tiny] }]);
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/stale/i);
    expect(res.stderr).toContain('below the 132.6 KB framework floor');
    expect(
      res.stderr,
      'The stale-floor message must quote the derived headroom (165.4 - 132.6 = 32.8).',
    ).toMatch(/32\.8 KB of app-owned headroom/);
    expect(res.stderr).not.toMatch(/43 KB/);
  });

  it('fails a route over the total budget', () => {
    const framework = writeChunk('framework.js', 132);
    const heavy = writeChunk('heavy.js', 40);
    writeManifest([{ route: '/', firstLoadChunkPaths: [framework, heavy] }]);
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/over the 165\.4 KB budget/i);
  });
});
