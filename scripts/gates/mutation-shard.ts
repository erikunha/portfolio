import { statSync } from 'node:fs';
import strykerConfig from '@/stryker.config.mjs';
import { trackedFiles } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { inMutateSet } from './check-mutation-changed.ts';

export interface SizedFile {
  path: string;
  size: number;
}

interface MainOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
}

const MUTATE_ROOTS = ['app/api', 'evals', 'features', 'lib'];
const EXIT_OK = 0;
const EXIT_BAD_ARGUMENTS = 2;
const ARGV_OFFSET = 2;
const EXPECTED_ARGUMENTS = 2;
const USAGE = 'usage: mutation-shard.ts <shard index> <shard count>';

export function mutateCandidates(): SizedFile[] {
  return trackedFiles(MUTATE_ROOTS)
    .filter((path) => inMutateSet(path, strykerConfig.mutate))
    .map((path) => ({ path, size: statSync(path).size }));
}

export function assignShards(files: readonly SizedFile[], count: number): string[][] {
  if (!Number.isInteger(count) || count < 1)
    throw new Error('shard count must be a positive integer');
  const shards: string[][] = Array.from({ length: count }, () => []);
  const totals: number[] = Array.from({ length: count }, () => 0);
  const ranked = [...files].sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
  for (const { path, size } of ranked) {
    const target = totals.indexOf(Math.min(...totals));
    shards[target]?.push(path);
    totals[target] = (totals[target] ?? 0) + size;
  }
  return shards.map((shard) => shard.sort());
}

export function shardOf(files: readonly SizedFile[], index: number, count: number): string[] {
  const shards = assignShards(files, count);
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new Error(`shard index must be an integer from 0 to ${count - 1}`);
  }
  return shards[index] ?? [];
}

export function main(
  argv: string[],
  { log = console.log, err = console.error }: MainOptions = {},
): number {
  const [index, count] = argv.map(Number);
  if (argv.length !== EXPECTED_ARGUMENTS || index === undefined || count === undefined) {
    err(USAGE);
    return EXIT_BAD_ARGUMENTS;
  }
  try {
    log(JSON.stringify(shardOf(mutateCandidates(), index, count)));
    return EXIT_OK;
  } catch (error) {
    err(`${(error as Error).message}. ${USAGE}`);
    return EXIT_BAD_ARGUMENTS;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
