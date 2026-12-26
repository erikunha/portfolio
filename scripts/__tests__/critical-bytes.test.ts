import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import {
  compareToBudget,
  cssHeadroomBytes,
  cssRounds,
  documentHeadroomBytes,
  documentRounds,
  renderBlockingStylesheets,
  servedBrotliBytes,
} from '../gates/critical-bytes';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/critical-bytes.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');

// Cliffs in bytes (1 KB = 1000 B): documents at 14.6, 43.8, 74.4 KB, one stylesheet round per 30.6 KB.
const DOC_CLIFF_1 = 14_600;
const DOC_CLIFF_2 = 43_800;
const DOC_CLIFF_3 = 74_400;
const CSS_CLIFF = 30_600;

// Deterministic stylesheet-like text. Quality 3, the level production serves, compresses it to
// 15,258 B; qualities 1, 2, 4, 5 and 11 give 16,288, 14,851, 15,526, 14,229 and 11,098 B, so a
// retuned level must fail here.
describe('servedBrotliBytes', () => {
  it('compresses a known stylesheet at the calibrated level', () => {
    let seed = 12_345;
    const next = () => {
      seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
      return seed;
    };
    let css = '';
    for (let i = 0; i < 1500; i += 1) {
      const colour = (next() % 0xffffff).toString(16).padStart(6, '0');
      css += `.c${i}{margin:${next() % 64}px ${next() % 64}px;padding:${next() % 32}px;color:#${colour};transition:opacity ${next() % 900}ms ease}\n`;
    }
    const expected = 15_258;
    const tolerance = 0.015;
    expect(Math.abs(servedBrotliBytes(Buffer.from(css)) - expected) / expected).toBeLessThan(
      tolerance,
    );
  });
});

describe('documentRounds', () => {
  it.each([
    [0, 0],
    [DOC_CLIFF_1, 0],
    [DOC_CLIFF_1 + 1, 1],
    [DOC_CLIFF_2, 1],
    [DOC_CLIFF_2 + 1, 2],
    [DOC_CLIFF_3, 2],
    [DOC_CLIFF_3 + 1, 3],
    [1_000_000, 3],
  ])('%i brotli bytes cost %i extra rounds', (bytes, rounds) => {
    expect(documentRounds(bytes)).toBe(rounds);
  });
});

describe('cssRounds', () => {
  it('costs nothing for no stylesheet or one at the cliff', () => {
    expect(cssRounds([])).toBe(0);
    expect(cssRounds([CSS_CLIFF])).toBe(0);
  });
  it('costs one round once a single sheet is over the cliff', () => {
    expect(cssRounds([CSS_CLIFF + 1])).toBe(1);
    expect(cssRounds([2 * CSS_CLIFF])).toBe(1);
    expect(cssRounds([2 * CSS_CLIFF + 1])).toBe(2);
  });
  it('adds the rounds of every blocking sheet, not their bytes', () => {
    expect(cssRounds([CSS_CLIFF, CSS_CLIFF])).toBe(0);
    expect(cssRounds([CSS_CLIFF + 1, CSS_CLIFF + 1])).toBe(2);
  });
});

describe('headroom', () => {
  it('is the distance to the next document cliff', () => {
    expect(documentHeadroomBytes(60_300)).toBe(DOC_CLIFF_3 - 60_300);
    expect(documentHeadroomBytes(0)).toBe(DOC_CLIFF_1);
  });
  it('is null above the last modelled document cliff', () => {
    expect(documentHeadroomBytes(DOC_CLIFF_3 + 1)).toBeNull();
  });
  it('is the smallest distance to the next cliff over the blocking sheets', () => {
    expect(cssHeadroomBytes([26_200, 17_700])).toBe(CSS_CLIFF - 26_200);
    expect(cssHeadroomBytes([CSS_CLIFF + 100])).toBe(2 * CSS_CLIFF - (CSS_CLIFF + 100));
    expect(cssHeadroomBytes([])).toBeNull();
  });
});

describe('renderBlockingStylesheets', () => {
  it('keeps blocking sheets once, in document order, whatever the attribute order', () => {
    const html = [
      '<link rel="stylesheet" href="/_next/static/chunks/a.css" data-precedence="next"/>',
      '<link href="/_next/static/chunks/b.css" rel="stylesheet"/>',
      '<link rel="stylesheet" href="/_next/static/chunks/a.css" data-precedence="next"/>',
    ].join('');
    expect(renderBlockingStylesheets(html)).toEqual([
      '/_next/static/chunks/a.css',
      '/_next/static/chunks/b.css',
    ]);
  });
  it('skips what does not block rendering', () => {
    const html = [
      '<link rel="preload" as="style" href="/p.css"/>',
      '<link rel="stylesheet" href="/print.css" media="print"/>',
      '<link rel="stylesheet" href="/off.css" disabled/>',
      '<link rel="icon" href="/icon.svg"/>',
      '<link rel="stylesheet" href="/screen.css" media="screen"/>',
    ].join('');
    expect(renderBlockingStylesheets(html)).toEqual(['/screen.css']);
  });
});

describe('compareToBudget', () => {
  const measured = [{ route: '/', documentRounds: 2, cssRounds: 0 }];
  it('passes at the budget and below it', () => {
    expect(
      compareToBudget(measured, { '/': { documentRounds: 2, cssRounds: 0 } }).failures,
    ).toEqual([]);
    expect(
      compareToBudget(measured, { '/': { documentRounds: 3, cssRounds: 1 } }).failures,
    ).toEqual([]);
  });
  it('names the route and the round that crossed', () => {
    const { failures } = compareToBudget(measured, { '/': { documentRounds: 1, cssRounds: 0 } });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^\/ .*document.*2.*1/);
    const css = compareToBudget([{ route: '/cv', documentRounds: 0, cssRounds: 1 }], {
      '/cv': { documentRounds: 0, cssRounds: 0 },
    });
    expect(css.failures[0]).toMatch(/^\/cv .*stylesheet.*1.*0/);
  });
  it('fails a route that has no committed budget', () => {
    const { failures } = compareToBudget(measured, {});
    expect(failures[0]).toMatch(/^\/ .*no budget/);
  });
  it('fails a budget entry for a route the build no longer prerenders', () => {
    const { failures } = compareToBudget(measured, {
      '/': { documentRounds: 2, cssRounds: 0 },
      '/gone': { documentRounds: 0, cssRounds: 0 },
    });
    expect(failures[0]).toMatch(/^\/gone .*not prerendered/);
  });
  it('lists a route that sits below its budget as slack, not a failure', () => {
    const { slack } = compareToBudget(measured, { '/': { documentRounds: 3, cssRounds: 0 } });
    expect(slack).toEqual(['/']);
  });
});

describe('critical-bytes.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let nextDir: string;
  let budgetFile: string;

  const write = (rel: string, body: string | Buffer) => {
    const file = join(nextDir, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  };
  // Random bytes do not compress, so the brotli size is the payload size plus a few bytes.
  const sheet = (name: string, bytes: number) => write(`static/chunks/${name}`, randomBytes(bytes));
  const page = (rel: string, sheets: string[], padBytes: number, meta?: object) => {
    const links = sheets
      .map(
        (s) => `<link rel="stylesheet" href="/_next/static/chunks/${s}" data-precedence="next"/>`,
      )
      .join('');
    write(
      `server/app/${rel}.html`,
      `<html><head>${links}</head><body>${randomBytes(padBytes).toString('base64')}</body></html>`,
    );
    if (meta) write(`server/app/${rel}.meta`, JSON.stringify(meta));
  };
  const writeBudget = (budget: object) => writeFileSync(budgetFile, JSON.stringify(budget));
  const run = () =>
    spawnSync(TSX, [SCRIPT, '--next-dir', nextDir, '--budget', budgetFile], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'critical-bytes-'));
    nextDir = join(root, '.next');
    budgetFile = join(root, 'budget.json');
    mkdirSync(nextDir, { recursive: true });
  });
  afterEach(() => {
    rmSync(dirname(nextDir), { recursive: true, force: true });
  });

  it('passes inside the budget and prints each route with its headroom', () => {
    sheet('g.css', 20_000);
    page('index', ['g.css'], 10_000);
    page('cv', ['g.css'], 40_000);
    writeBudget({
      '/': { documentRounds: 1, cssRounds: 0 },
      '/cv': { documentRounds: 2, cssRounds: 0 },
    });
    const res = run();
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/\/cv\s+\d+\.\d\s+20\.0/);
    expect(res.stdout).toMatch(/headroom/i);
  });

  it('fails when the global stylesheet grows across the cliff', () => {
    sheet('g.css', CSS_CLIFF + 500);
    page('index', ['g.css'], 1_000);
    writeBudget({ '/': { documentRounds: 0, cssRounds: 0 } });
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/^\/ .*stylesheet/m);
  });

  it('passes a small page and fails a grown one through the gate command', () => {
    const gate = () =>
      runGate('critical-bytes', {
        cwd: process.cwd(),
        args: ['--next-dir', nextDir, '--budget', budgetFile],
      });
    sheet('g.css', 1_000);
    page('index', ['g.css'], 1_000);
    writeBudget({ '/': { documentRounds: 0, cssRounds: 0 } });
    expect(gate().status).toBe(0);
    sheet('g.css', CSS_CLIFF + 500);
    expect(gate().status).toBe(1);
  });

  it('fails when a document grows across a cliff', () => {
    sheet('g.css', 1_000);
    page('summary', ['g.css'], 30_000);
    writeBudget({ '/summary': { documentRounds: 0, cssRounds: 0 } });
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/^\/summary .*document/m);
  });

  it('ignores the error and catch-all pages the app never serves as a route', () => {
    sheet('g.css', 1_000);
    page('index', ['g.css'], 1_000);
    page('_not-found', ['g.css'], 1_000);
    page('[...missing]', ['g.css'], 1_000);
    page('pt/[...missing]', ['g.css'], 1_000);
    writeBudget({ '/': { documentRounds: 1, cssRounds: 0 } });
    expect(run().status).toBe(0);
  });

  it('reads nested routes such as /links/en and /design-system/tokens', () => {
    sheet('g.css', 1_000);
    page('links/en', ['g.css'], 1_000);
    page('design-system/tokens', ['g.css'], 1_000);
    writeBudget({
      '/links/en': { documentRounds: 1, cssRounds: 0 },
      '/design-system/tokens': { documentRounds: 1, cssRounds: 0 },
    });
    expect(run().status).toBe(0);
  });

  it('labels a partially prerendered route as shell only', () => {
    sheet('g.css', 1_000);
    page('index', ['g.css'], 1_000, { postponed: '{"x":1}' });
    page('cv', ['g.css'], 1_000, { status: 200 });
    writeBudget({
      '/': { documentRounds: 1, cssRounds: 0 },
      '/cv': { documentRounds: 1, cssRounds: 0 },
    });
    const res = run();
    expect(res.stdout).toMatch(/^\/\s.*shell/m);
    expect(res.stdout).not.toMatch(/^\/cv\s.*shell/m);
  });

  it('fails when the build output is absent: a missing build must never read as a pass', () => {
    writeBudget({});
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/pnpm build/);
  });

  it('measures a stylesheet whose href carries a query string', () => {
    sheet('g.css', 1_000);
    write(
      'server/app/index.html',
      '<html><head><link rel="stylesheet" href="/_next/static/chunks/g.css?dpl=abc"/></head></html>',
    );
    writeBudget({ '/': { documentRounds: 0, cssRounds: 0 } });
    const res = run();
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/^\/\s+\d+\.\d\s+1\.0/m);
  });

  it('fails when a page blocks on a stylesheet the build does not own', () => {
    write(
      'server/app/index.html',
      '<html><head><link rel="stylesheet" href="https://cdn.example/x.css"/></head></html>',
    );
    writeBudget({ '/': { documentRounds: 0, cssRounds: 0 } });
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/cdn\.example/);
  });

  it('fails when a page names a stylesheet that is not on disk', () => {
    page('index', ['missing.css'], 1_000);
    writeBudget({ '/': { documentRounds: 1, cssRounds: 0 } });
    const res = run();
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/missing\.css/);
  });
});
