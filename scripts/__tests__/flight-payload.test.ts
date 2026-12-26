import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { compareFlightToBudget, readFlight } from '../gates/flight-payload';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/flight-payload.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');

const chunk = (row: string) => `<script>self.__next_f.push([1,${JSON.stringify(row)}])</script>`;
const BOOTSTRAP = '<script>(self.__next_f=self.__next_f||[]).push([0])</script>';
const noise = (bytes: number) => randomBytes(bytes).toString('base64');
const page = (...scripts: string[]) =>
  `<html><head></head><body><main>markup</main>${scripts.join('')}</body></html>`;

describe('readFlight', () => {
  it('decodes every inline chunk in document order and counts the bytes the document carries', () => {
    const first = chunk('1:"$Sreact.fragment"\n');
    const second = chunk('2:["$","p",null,{"children":"say \\"hi\\""}]\n');
    const flight = readFlight(page(BOOTSTRAP, first, second));
    expect(flight.chunks).toBe(2);
    expect(flight.decoded).toBe(
      '1:"$Sreact.fragment"\n2:["$","p",null,{"children":"say \\"hi\\""}]\n',
    );
    expect(flight.inlineBytes).toBe(Buffer.byteLength(first) + Buffer.byteLength(second));
  });

  it('reads no flight from a document that inlines none', () => {
    expect(readFlight(page(BOOTSTRAP))).toEqual({ chunks: 0, decoded: '', inlineBytes: 0 });
  });

  it('leaves other inline scripts out of the count', () => {
    const flight = readFlight(page('<script>window.x=1</script>', chunk('3:null\n')));
    expect(flight.chunks).toBe(1);
    expect(flight.decoded).toBe('3:null\n');
  });
});

describe('compareFlightToBudget', () => {
  const budget = { '/': { flightKb: 10 } };

  it('passes a payload at or under its budget', () => {
    expect(
      compareFlightToBudget([{ route: '/', chunks: 4, brotliBytes: 10_000 }], budget).failures,
    ).toEqual([]);
  });

  it('fails a payload one byte over its budget and names the route', () => {
    const { failures } = compareFlightToBudget(
      [{ route: '/', chunks: 4, brotliBytes: 10_001 }],
      budget,
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^\/ /);
  });

  it('fails a budgeted route whose document carries no flight chunk, so a changed inline format never reads as a pass', () => {
    const { failures } = compareFlightToBudget([{ route: '/', chunks: 0, brotliBytes: 0 }], budget);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/no flight/i);
  });

  it('fails a budgeted route the build did not prerender', () => {
    expect(compareFlightToBudget([], budget).failures).toHaveLength(1);
  });

  it('names a route that sits far enough under its budget to tighten', () => {
    const { slack } = compareFlightToBudget(
      [{ route: '/', chunks: 4, brotliBytes: 5_000 }],
      budget,
    );
    expect(slack).toEqual(['/']);
  });

  it('leaves a route close under its budget alone', () => {
    const { slack } = compareFlightToBudget(
      [{ route: '/', chunks: 4, brotliBytes: 9_500 }],
      budget,
    );
    expect(slack).toEqual([]);
  });
});

describe('flight-payload.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  let nextDir: string;
  let budgetFile: string;

  const writePage = (rel: string, html: string) => {
    const file = join(nextDir, 'server/app', `${rel}.html`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
  };
  const writeBudget = (budget: object) => writeFileSync(budgetFile, JSON.stringify(budget));
  const run = () =>
    spawnSync(TSX, [SCRIPT, '--next-dir', nextDir, '--budget', budgetFile], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'flight-payload-'));
    nextDir = join(root, '.next');
    budgetFile = join(root, 'budget.json');
    mkdirSync(nextDir, { recursive: true });
  });
  afterEach(() => {
    rmSync(dirname(nextDir), { recursive: true, force: true });
  });

  it('passes inside the budget and prints each route with its headroom', () => {
    writePage('index', page(chunk(noise(3_000))));
    writePage('pt', page(chunk(noise(3_000))));
    writeBudget({ '/': { flightKb: 6 }, '/pt': { flightKb: 6 } });
    const res = run();
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/^\/pt\s/m);
    expect(res.stdout).toMatch(/headroom/i);
  });

  it('fails when a home flight payload grows past its budget', () => {
    writePage('index', page(chunk(noise(9_000))));
    writeBudget({ '/': { flightKb: 6 } });
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/^\/ .*budget/m);
  });

  it('passes a small payload and fails a grown one through the gate command', () => {
    const gate = () =>
      runGate('flight-payload', {
        cwd: process.cwd(),
        args: ['--next-dir', nextDir, '--budget', budgetFile],
      });
    writeBudget({ '/': { flightKb: 6 } });
    writePage('index', page(chunk(noise(3_000))));
    expect(gate().status).toBe(0);
    writePage('index', page(chunk(noise(9_000))));
    expect(gate().status).toBe(1);
  });

  it('ignores how much markup the document holds', () => {
    writePage('index', page(noise(40_000), chunk(noise(3_000))));
    writeBudget({ '/': { flightKb: 6 } });
    expect(run().status).toBe(0);
  });

  it('fails a budgeted document with no flight chunk', () => {
    writePage('index', page(BOOTSTRAP));
    writeBudget({ '/': { flightKb: 6 } });
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/no flight/i);
  });

  it('exits 2 when there is no build to read', () => {
    writeBudget({ '/': { flightKb: 6 } });
    const res = run();
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/pnpm build/);
  });

  it('exits 2 on a budget it cannot read', () => {
    writePage('index', page(chunk(noise(3_000))));
    writeFileSync(budgetFile, '{ not json');
    expect(run().status).toBe(2);
  });
});
