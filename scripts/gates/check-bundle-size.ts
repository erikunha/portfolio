import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  CHUNKS_DIR,
  type ChunkSize,
  chunkReferences,
  partitionClientChunks,
  type RouteChunks,
} from '../lib/client-partition';
import { gzipBytes } from '../lib/gzip-size';
import { measureServerTraces } from './server-trace';

const DEFAULT_MAX_CLIENT_KB = '220';
const ROUTE_MANIFEST = '.next/diagnostics/route-bundle-stats.json';
const HOME_ROUTES = ['/', '/pt'];
const GROUP_INDENT_WIDTH = 6;
const GROUP_LABEL_WIDTH = 19;
const GROUP_BYTES_WIDTH = 7;
const TOP_CHUNK_COUNT = 5;
const BYTES_PER_KB = 1024;
const KB_COLUMN_WIDTH = 7;
const SIZE_DECIMALS = 1;
const READ_FAILURE_EXIT_CODE = 2;
const SERVER_DIR = '.next/server';
const ROUTE_TRACE_PREFIX = 'app/';
const MAX_SERVER_TRACE_BYTES = 6_000_000;
const BYTES_PER_MB = 1_000_000;
const GLOBAL_ERROR_PAGE_MARK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const REGEX_LOOKBEHIND = /\(\?<[=!]/;

const { values } = parseArgs({
  options: {
    'max-client-kb': { type: 'string', default: DEFAULT_MAX_CLIENT_KB },
  },
});

const MAX_CLIENT_KB = Number(values['max-client-kb']);
const MAX_CLIENT_BYTES = MAX_CLIENT_KB * BYTES_PER_KB;

const formatBytes = (bytes: number): string => `${bytes.toLocaleString('en-US')} B`;
const formatKb = (bytes: number): string => (bytes / BYTES_PER_KB).toFixed(SIZE_DECIMALS);
const formatMb = (bytes: number): string => (bytes / BYTES_PER_MB).toFixed(SIZE_DECIMALS);

function readRouteManifest(): RouteChunks[] {
  const manifest: unknown = JSON.parse(readFileSync(ROUTE_MANIFEST, 'utf8'));
  if (!Array.isArray(manifest)) throw new Error(`${ROUTE_MANIFEST} is not a list of routes`);
  return manifest;
}

function printGroups(chunks: readonly ChunkSize[]): void {
  const partition = partitionClientChunks({
    chunks,
    routes: readRouteManifest(),
    homeRoutes: HOME_ROUTES,
    referencesOf: (name) => chunkReferences(readFileSync(join(CHUNKS_DIR, name), 'utf8')),
  });
  const groups = [
    ['home first load', partition.homeFirstLoad],
    ['home on demand', partition.homeOnDemand],
    ['outside home', partition.outsideHome],
  ] as const;
  for (const [label, group] of groups) {
    const bytes = group.reduce((sum, chunk) => sum + chunk.bytes, 0);
    console.log(
      `${' '.repeat(GROUP_INDENT_WIDTH)}${label.padEnd(GROUP_LABEL_WIDTH)}${bytes.toLocaleString('en-US').padStart(GROUP_BYTES_WIDTH)} B  (${group.length} chunks)`,
    );
  }
}

let failed = false;

console.log(`\nBundle size gate · client chunks: ${MAX_CLIENT_KB}KB\n`);

try {
  const chunks = readdirSync(CHUNKS_DIR).filter((f) => f.endsWith('.js'));
  if (chunks.length === 0) {
    console.error(`No client chunks in ${CHUNKS_DIR}, did the build run?`);
    process.exit(READ_FAILURE_EXIT_CODE);
  }
  const sizes: ChunkSize[] = chunks.map((name) => ({
    name,
    bytes: gzipBytes(join(CHUNKS_DIR, name)),
  }));
  const totalBytes = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
  const ok = totalBytes <= MAX_CLIENT_BYTES;
  console.log(
    `${ok ? 'OK  ' : 'FAIL'}  client chunks total ${formatBytes(totalBytes)} (${formatKb(totalBytes)}KB) / ${formatBytes(MAX_CLIENT_BYTES)} (${MAX_CLIENT_KB}KB)`,
  );
  if (!ok) failed = true;
  const errorPageChunks = chunks.filter((name) =>
    readFileSync(join(CHUNKS_DIR, name), 'utf8').includes(GLOBAL_ERROR_PAGE_MARK),
  );
  if (errorPageChunks.length !== 1) {
    console.log(
      `FAIL  the global error page ships in ${errorPageChunks.length} client chunks, expected 1: ${errorPageChunks.join(', ')}`,
    );
    console.log(
      '      In several chunks: keep its import in instrumentation-client.ts, so later chunks reuse the startup copy. In none: GLOBAL_ERROR_PAGE_MARK no longer matches the page.',
    );
    failed = true;
  }
  const unparsable = chunks.filter((name) =>
    REGEX_LOOKBEHIND.test(readFileSync(join(CHUNKS_DIR, name), 'utf8')),
  );
  if (unparsable.length > 0) {
    failed = true;
    console.log(
      `FAIL  regex lookbehind in ${unparsable.sort().join(', ')}: Safari before 16.4 cannot parse the chunk, and browserslist in package.json supports Safari 15.4`,
    );
  }
  try {
    printGroups(sizes);
  } catch (e) {
    console.error(
      `Could not group the chunks by the route manifest ${ROUTE_MANIFEST}, did the build run?`,
      e instanceof Error ? e.message : String(e),
    );
    process.exit(READ_FAILURE_EXIT_CODE);
  }
  console.log(`\nLargest ${TOP_CHUNK_COUNT} chunks (gzip)`);
  for (const { name, bytes } of sizes.sort((a, b) => b.bytes - a.bytes).slice(0, TOP_CHUNK_COUNT)) {
    console.log(`  ${formatKb(bytes).padStart(KB_COLUMN_WIDTH)}KB  ${name}`);
  }
} catch (e) {
  console.error(
    'Could not read chunks dir, did the build run?',
    e instanceof Error ? e.message : String(e),
  );
  process.exit(READ_FAILURE_EXIT_CODE);
}

try {
  const traces = measureServerTraces(SERVER_DIR);
  const [largest] = traces;
  if (!largest || !traces.some(({ route }) => route.startsWith(ROUTE_TRACE_PREFIX))) {
    console.error(`No route trace under ${SERVER_DIR}/${ROUTE_TRACE_PREFIX}, did the build run?`);
    process.exit(READ_FAILURE_EXIT_CODE);
  }
  const ok = largest.bytes <= MAX_SERVER_TRACE_BYTES;
  console.log(
    `\n${ok ? 'OK  ' : 'FAIL'}  largest server trace ${largest.route}: ${formatBytes(largest.bytes)} (${formatMb(largest.bytes)}MB) in ${largest.files} files / ${formatBytes(MAX_SERVER_TRACE_BYTES)} (${formatMb(MAX_SERVER_TRACE_BYTES)}MB), ${traces.length} traces read`,
  );
  if (!ok) {
    failed = true;
    console.log(
      '      A path computed at run time makes Next trace whole folders. Check new readFileSync and readdirSync calls, and mark a computed root with /* turbopackIgnore: true */.',
    );
  }
} catch (e) {
  console.error(
    'Could not read server traces, did the build run?',
    e instanceof Error ? e.message : String(e),
  );
  process.exit(READ_FAILURE_EXIT_CODE);
}

console.log();
process.exit(failed ? 1 : 0);
