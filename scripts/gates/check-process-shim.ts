import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isAllowedRead,
  parseChunk,
  type ShimRead,
  shimModuleIds,
  shimReads,
} from './process-shim-reads';

const CHUNKS_DIR = '.next/static/chunks';
const READ_FAILURE_EXIT_CODE = 2;

function readChunks() {
  return readdirSync(CHUNKS_DIR, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js'))
    .map((name) => parseChunk(name, readFileSync(join(CHUNKS_DIR, name), 'utf8')));
}

function fail(message: string): never {
  console.error(`FAIL  ${message}`);
  process.exit(1);
}

function describeReads(allowed: readonly ShimRead[]): string[] {
  const byChunk = new Map<string, Set<string>>();
  for (const { chunk, property } of allowed) {
    byChunk.set(chunk, (byChunk.get(chunk) ?? new Set()).add(property));
  }
  return [...byChunk].map(([chunk, properties]) => `      ${chunk}: ${[...properties].join(', ')}`);
}

let chunks: ReturnType<typeof readChunks>;
try {
  chunks = readChunks();
} catch (e) {
  console.error(
    'Could not read chunks dir, did the build run?',
    e instanceof Error ? e.message : String(e),
  );
  process.exit(READ_FAILURE_EXIT_CODE);
}

const ids = shimModuleIds(chunks);
if (ids.size === 0) fail(`no chunk holds the process shim under ${CHUNKS_DIR}`);
const reads = chunks.flatMap((chunk) => shimReads(chunk, ids));
if (reads.length === 0) fail(`no chunk reads the process shim under ${CHUNKS_DIR}`);
const unknown = reads.filter((read) => !isAllowedRead(read));
for (const { chunk, property } of unknown) {
  console.error(`FAIL  ${chunk} reads ${property} from the process shim`);
}
if (unknown.length > 0) process.exit(1);
console.log('OK    the client chunks read only env and emit from the process shim');
console.log(describeReads(reads).join('\n'));
