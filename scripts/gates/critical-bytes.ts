import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brotliCompressSync, constants } from 'node:zlib';
import { isMain } from '../lib/is-main';

// Mobile Lighthouse FCP on a throttled link is paid in network round trips, not in bytes. Measured
// on production (Lighthouse 13.8 default mobile simulation):
//   FCP ~= 758 ms + 150 ms per extra document round + 150 ms per render-blocking stylesheet round.
// A document moves up a round each time its brotli size crosses a cliff; a stylesheet moves up a
// round per 30.6 KB. The gate is deterministic: it computes rounds from the build's own bytes and
// fails when a route needs more rounds than its committed budget. Bytes below the cliff are free.

const BYTES_PER_KB = 1000;
// 14.6 KB is ten 1460-byte segments (the initial congestion window), 43.8 KB is thirty.
const DOCUMENT_CLIFFS_KB: readonly number[] = [14.6, 43.8, 74.4];
const STYLESHEET_ROUND_KB = 30.6;
const DOCUMENT_CLIFFS_BYTES = DOCUMENT_CLIFFS_KB.map((kb) => kb * BYTES_PER_KB);
const STYLESHEET_ROUND_BYTES = STYLESHEET_ROUND_KB * BYTES_PER_KB;
// Quality 3 reproduces the production edge sizes: `/` 63,236 B served against 63,233 B here, `/pt`
// 64,837 against 64,833, sheets 16,796 and 25,890 B against the same. Quality 2 reads about 3% high
// and quality 4 about 6% low; quality 11 would read 20 to 30% small and hand out headroom the edge
// does not have.
const SERVED_BROTLI_QUALITY = 3;

const KB_DECIMALS = 1;
const ROUTE_COLUMN_WIDTH = 42;
const KB_COLUMN_WIDTH = 6;
const ROUNDS_COLUMN_WIDTH = 9;
const FAILURE_EXIT_CODE = 1;
const MISSING_INPUT_EXIT_CODE = 2;

const DEFAULT_NEXT_DIR = '.next';
const DEFAULT_BUDGET = join(dirname(fileURLToPath(import.meta.url)), 'critical-bytes.budget.json');
const APP_DIR = 'server/app';
const NEXT_URL_PREFIX = '/_next/';

export interface RouteBudget {
  documentRounds: number;
  cssRounds: number;
}
export type Budget = Record<string, RouteBudget>;

export interface RouteMeasurement {
  route: string;
  documentRounds: number;
  cssRounds: number;
}

interface RouteReading extends RouteMeasurement {
  documentBytes: number;
  stylesheetBytes: number[];
  shellOnly: boolean;
}

export const documentRounds = (brotliBytes: number): number =>
  DOCUMENT_CLIFFS_BYTES.filter((cliff) => brotliBytes > cliff).length;

const sheetRounds = (brotliBytes: number): number =>
  Math.max(0, Math.ceil(brotliBytes / STYLESHEET_ROUND_BYTES) - 1);

export const cssRounds = (sheetBytes: readonly number[]): number =>
  sheetBytes.reduce((sum, bytes) => sum + sheetRounds(bytes), 0);

export const documentHeadroomBytes = (brotliBytes: number): number | null => {
  const next = DOCUMENT_CLIFFS_BYTES.find((cliff) => brotliBytes <= cliff);
  return next === undefined ? null : next - brotliBytes;
};

export const cssHeadroomBytes = (sheetBytes: readonly number[]): number | null => {
  if (sheetBytes.length === 0) return null;
  return Math.min(
    ...sheetBytes.map((bytes) => (sheetRounds(bytes) + 1) * STYLESHEET_ROUND_BYTES - bytes),
  );
};

const ATTRIBUTE = /([a-zA-Z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const LINK_TAG = /<link\b([^>]*)>/gi;

// Hrefs of the stylesheets that hold first paint: a link with rel=stylesheet that is neither
// disabled nor print-only. Document order, each href once.
export function renderBlockingStylesheets(html: string): string[] {
  const hrefs: string[] = [];
  for (const [, attributes = ''] of html.matchAll(LINK_TAG)) {
    const attrs = new Map<string, string>();
    for (const [, name = '', double, single] of attributes.matchAll(ATTRIBUTE)) {
      attrs.set(name.toLowerCase(), double ?? single ?? '');
    }
    const href = attrs.get('href');
    const blocking =
      attrs.get('rel')?.toLowerCase() === 'stylesheet' &&
      !attrs.has('disabled') &&
      attrs.get('media')?.trim().toLowerCase() !== 'print';
    if (blocking && href && !hrefs.includes(href)) hrefs.push(href);
  }
  return hrefs;
}

export function compareToBudget(
  measured: readonly RouteMeasurement[],
  budget: Budget,
): { failures: string[]; slack: string[] } {
  const failures: string[] = [];
  const slack: string[] = [];
  for (const { route, documentRounds: docs, cssRounds: css } of measured) {
    const allowed = budget[route];
    if (!allowed) {
      failures.push(`${route} has no budget in critical-bytes.budget.json, commit one.`);
      continue;
    }
    if (docs > allowed.documentRounds) {
      failures.push(
        `${route} document needs ${docs} extra rounds, budget ${allowed.documentRounds}: its brotli size crossed a cliff.`,
      );
    }
    if (css > allowed.cssRounds) {
      failures.push(
        `${route} stylesheet needs ${css} extra rounds, budget ${allowed.cssRounds}: a render-blocking sheet crossed its cliff.`,
      );
    }
    if (docs < allowed.documentRounds || css < allowed.cssRounds) slack.push(route);
  }
  const seen = new Set(measured.map((row) => row.route));
  for (const route of Object.keys(budget)) {
    if (!seen.has(route))
      failures.push(`${route} has a budget but is not prerendered by this build.`);
  }
  return { failures, slack };
}

export const servedBrotliBytes = (body: Buffer): number =>
  brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: SERVED_BROTLI_QUALITY } })
    .length;

const fail = (message: string, code = MISSING_INPUT_EXIT_CODE): never => {
  console.error(message);
  process.exit(code);
};

// Prerendered pages only. `_not-found`, `_global-error` and the `[...missing]` catch-alls are never
// served as a route a visitor lands on.
const isRoutePage = (rel: string): boolean =>
  rel.endsWith('.html') &&
  !rel.split('/').some((part) => part.startsWith('_') || part.includes('['));

const routeOf = (rel: string): string => {
  const path = rel.slice(0, -'.html'.length);
  return path === 'index' ? '/' : `/${path}`;
};

function readBudget(file: string): Budget {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return fail(
      `Cannot read the budget ${file}: ${error instanceof Error ? error.message : error}`,
    );
  }
  return parsed as Budget;
}

function measure(nextDir: string): RouteReading[] {
  const appDir = join(nextDir, APP_DIR);
  let entries: string[];
  try {
    entries = readdirSync(appDir, { recursive: true, encoding: 'utf8' });
  } catch {
    return fail(
      `${appDir} does not exist. Run \`pnpm build\` first, this gate reads the build's prerendered HTML and a missing build must never read as a pass.`,
    );
  }
  const pages = entries.filter(isRoutePage).sort();
  if (pages.length === 0) {
    return fail(
      `${appDir} holds no prerendered HTML. The build emitted no pages, refusing to pass.`,
    );
  }
  return pages.map((rel) => {
    const document = readFileSync(join(appDir, rel));
    const stylesheetBytes = renderBlockingStylesheets(document.toString('utf8')).map((href) => {
      if (!href.startsWith(NEXT_URL_PREFIX)) {
        return fail(
          `${routeOf(rel)} links a stylesheet outside /_next/: ${href}. Cannot measure it.`,
        );
      }
      const file = join(nextDir, href.slice(NEXT_URL_PREFIX.length).split('?')[0] ?? '');
      try {
        return servedBrotliBytes(readFileSync(file));
      } catch {
        return fail(`${routeOf(rel)} names a stylesheet that is not on disk: ${href}. Rebuild.`);
      }
    });
    const bytes = servedBrotliBytes(document);
    return {
      route: routeOf(rel),
      documentBytes: bytes,
      stylesheetBytes,
      documentRounds: documentRounds(bytes),
      cssRounds: cssRounds(stylesheetBytes),
      shellOnly: isPartiallyPrerendered(join(appDir, `${rel.slice(0, -'.html'.length)}.meta`)),
    };
  });
}

// A partially prerendered route streams more document after the static shell, at request time.
// The prerendered HTML is then a lower bound on what the visitor downloads.
function isPartiallyPrerendered(metaFile: string): boolean {
  try {
    const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as { postponed?: unknown };
    return typeof meta.postponed === 'string' && meta.postponed.length > 0;
  } catch {
    return false;
  }
}

const kb = (bytes: number): string => (bytes / BYTES_PER_KB).toFixed(KB_DECIMALS);
const headroomKb = (bytes: number | null): string => (bytes === null ? 'none' : kb(bytes));

function main(): void {
  const { values } = parseArgs({
    options: {
      'next-dir': { type: 'string', default: DEFAULT_NEXT_DIR },
      budget: { type: 'string', default: DEFAULT_BUDGET },
    },
  });
  const budget = readBudget(values.budget ?? DEFAULT_BUDGET);
  const readings = measure(values['next-dir'] ?? DEFAULT_NEXT_DIR);

  const rows = ['route', 'doc KB', 'CSS KB', 'doc rnd', 'css rnd'];
  console.log(
    `${rows[0]?.padEnd(ROUTE_COLUMN_WIDTH)} ${(rows[1] ?? '').padStart(KB_COLUMN_WIDTH)} ${(rows[2] ?? '').padStart(KB_COLUMN_WIDTH)} ${(rows[3] ?? '').padStart(ROUNDS_COLUMN_WIDTH)} ${(rows[4] ?? '').padStart(ROUNDS_COLUMN_WIDTH)}  headroom to next cliff (KB)`,
  );
  for (const row of readings) {
    const css = row.stylesheetBytes.reduce((sum, bytes) => sum + bytes, 0);
    const note = row.shellOnly ? '  (shell only: streamed content not counted)' : '';
    console.log(
      `${row.route.padEnd(ROUTE_COLUMN_WIDTH)} ${kb(row.documentBytes).padStart(KB_COLUMN_WIDTH)} ${kb(css).padStart(KB_COLUMN_WIDTH)} ${String(row.documentRounds).padStart(ROUNDS_COLUMN_WIDTH)} ${String(row.cssRounds).padStart(ROUNDS_COLUMN_WIDTH)}  doc ${headroomKb(documentHeadroomBytes(row.documentBytes))}, css ${headroomKb(cssHeadroomBytes(row.stylesheetBytes))}${note}`,
    );
  }

  const { failures, slack } = compareToBudget(readings, budget);
  if (failures.length > 0) {
    console.error(`\nFAIL: ${failures.length} route(s) cross a network round-trip cliff.`);
    for (const failure of failures) console.error(failure);
    console.error(
      'Each extra round costs about 150 ms of mobile FCP. Cut the bytes below the cliff; raise the budget only with a DECISIONS.md entry.',
    );
    process.exit(FAILURE_EXIT_CODE);
  }
  console.log(`\nOK  ${readings.length} routes within their committed round budget`);
  if (slack.length > 0) {
    console.log(`Below budget, tighten critical-bytes.budget.json: ${slack.join(', ')}`);
  }
}

if (isMain(import.meta.url)) main();
