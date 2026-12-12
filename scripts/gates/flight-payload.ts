import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isMain } from '../lib/is-main';
import { servedBrotliBytes } from './critical-bytes';

const BYTES_PER_KB = 1000;
const KB_DECIMALS = 1;
const TIGHTEN_SLACK_FRACTION = 0.1;
const ROUTE_COLUMN_WIDTH = 8;
const KB_COLUMN_WIDTH = 10;
const FAILURE_EXIT_CODE = 1;
const MISSING_INPUT_EXIT_CODE = 2;

const DEFAULT_NEXT_DIR = '.next';
const DEFAULT_BUDGET = join(dirname(fileURLToPath(import.meta.url)), 'flight-payload.budget.json');
const APP_DIR = 'server/app';
const ROOT_ROUTE = '/';
const ROOT_PAGE = 'index';
const PAGE_EXTENSION = '.html';

const FLIGHT_CHUNK = /<script>self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)<\/script>/g;

export interface RouteFlightBudget {
  flightKb: number;
}
export type FlightBudget = Record<string, RouteFlightBudget>;

export interface Flight {
  chunks: number;
  decoded: string;
  inlineBytes: number;
}

export interface RouteFlight {
  route: string;
  chunks: number;
  brotliBytes: number;
}

interface RouteReading extends RouteFlight {
  inlineBytes: number;
  decodedBytes: number;
}

export function readFlight(html: string): Flight {
  let chunks = 0;
  let decoded = '';
  let inlineBytes = 0;
  for (const [script, row = '""'] of html.matchAll(FLIGHT_CHUNK)) {
    chunks += 1;
    decoded += JSON.parse(row) as string;
    inlineBytes += Buffer.byteLength(script);
  }
  return { chunks, decoded, inlineBytes };
}

const inlineFlight = (html: string): string =>
  [...html.matchAll(FLIGHT_CHUNK)].map(([script]) => script).join('');

const kb = (bytes: number): string => (bytes / BYTES_PER_KB).toFixed(KB_DECIMALS);

export function compareFlightToBudget(
  measured: readonly RouteFlight[],
  budget: FlightBudget,
): { failures: string[]; slack: string[] } {
  const failures: string[] = [];
  const slack: string[] = [];
  const byRoute = new Map(measured.map((row) => [row.route, row]));
  for (const [route, { flightKb }] of Object.entries(budget)) {
    const row = byRoute.get(route);
    const allowed = flightKb * BYTES_PER_KB;
    if (!row) {
      failures.push(`${route} has a flight budget but is not prerendered by this build.`);
    } else if (row.chunks === 0) {
      failures.push(
        `${route} carries no flight chunk this gate can read: the inline format changed, fix the reader before trusting a pass.`,
      );
    } else if (row.brotliBytes > allowed) {
      failures.push(
        `${route} inlines ${kb(row.brotliBytes)} KB of flight payload, over its ${kb(allowed)} KB budget.`,
      );
    } else if (row.brotliBytes < allowed * (1 - TIGHTEN_SLACK_FRACTION)) {
      slack.push(route);
    }
  }
  return { failures, slack };
}

const fail = (message: string, code = MISSING_INPUT_EXIT_CODE): never => {
  console.error(message);
  process.exit(code);
};

const pageOf = (route: string): string =>
  `${route === ROOT_ROUTE ? ROOT_PAGE : route.slice(ROOT_ROUTE.length)}${PAGE_EXTENSION}`;

function readBudget(file: string): FlightBudget {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as FlightBudget;
  } catch (error) {
    return fail(
      `Cannot read the budget ${file}: ${error instanceof Error ? error.message : error}`,
    );
  }
}

function measure(nextDir: string, routes: readonly string[]): RouteReading[] {
  const appDir = join(nextDir, APP_DIR);
  if (!existsSync(appDir)) {
    fail(
      `${appDir} does not exist. Run \`pnpm build\` first, this gate reads the build's prerendered HTML and a missing build must never read as a pass.`,
    );
  }
  return routes.flatMap((route) => {
    const file = join(appDir, pageOf(route));
    if (!existsSync(file)) return [];
    const html = readFileSync(file, 'utf8');
    const { chunks, decoded, inlineBytes } = readFlight(html);
    return [
      {
        route,
        chunks,
        inlineBytes,
        decodedBytes: Buffer.byteLength(decoded),
        brotliBytes: servedBrotliBytes(Buffer.from(inlineFlight(html))),
      },
    ];
  });
}

function main(): void {
  const { values } = parseArgs({
    options: {
      'next-dir': { type: 'string', default: DEFAULT_NEXT_DIR },
      budget: { type: 'string', default: DEFAULT_BUDGET },
    },
  });
  const budget = readBudget(values.budget ?? DEFAULT_BUDGET);
  const readings = measure(values['next-dir'] ?? DEFAULT_NEXT_DIR, Object.keys(budget));

  const columns = ['inline KB', 'decoded KB', 'brotli KB', 'budget KB'];
  console.log(
    `${'route'.padEnd(ROUTE_COLUMN_WIDTH)} ${columns.map((name) => name.padStart(KB_COLUMN_WIDTH)).join(' ')}  headroom (KB)`,
  );
  for (const row of readings) {
    const allowed = (budget[row.route]?.flightKb ?? 0) * BYTES_PER_KB;
    const cells = [row.inlineBytes, row.decodedBytes, row.brotliBytes, allowed];
    console.log(
      `${row.route.padEnd(ROUTE_COLUMN_WIDTH)} ${cells.map((bytes) => kb(bytes).padStart(KB_COLUMN_WIDTH)).join(' ')}  ${kb(allowed - row.brotliBytes)}`,
    );
  }

  const { failures, slack } = compareFlightToBudget(readings, budget);
  if (failures.length > 0) {
    console.error(`\nFAIL: ${failures.length} route(s) break the flight payload budget.`);
    for (const failure of failures) console.error(failure);
    console.error(
      'The flight payload is the server component tree and every prop a client island receives, inlined in the document beside the markup. Trim what a section hands its islands, share repeated elements, keep React keys short; raise the budget only with a DECISIONS.md entry.',
    );
    process.exit(FAILURE_EXIT_CODE);
  }
  console.log(`\nOK  ${readings.length} routes within their flight payload budget`);
  if (slack.length > 0) {
    console.log(`Below budget, tighten flight-payload.budget.json: ${slack.join(', ')}`);
  }
}

if (isMain(import.meta.url)) main();
