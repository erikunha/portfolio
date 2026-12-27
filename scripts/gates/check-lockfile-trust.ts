#!/usr/bin/env tsx
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { gitText, isAbsentCommit, showAtRef } from '../lib/git';
import { isMain } from '../lib/is-main';
import {
  isExcluded,
  judge,
  type LockfileEntry,
  lockfileEntries,
  type TrustPolicy,
  trustPolicy,
  type Verdict,
} from '../lib/lockfile-trust';
import { fetchPackument, mapBounded, type RegistryFetch } from '../lib/npm-registry';

export type { RegistryFetch };

const LOCKFILE = 'pnpm-lock.yaml';
const WORKSPACE = 'pnpm-workspace.yaml';
const DEFAULT_UPSTREAM = 'origin/main';
const CONCURRENT_REQUESTS = 8;
const EXIT = { trusted: 0, downgrade: 1, unchecked: 3 } as const;
const LABEL = '[lockfile-trust]';

export interface CheckOptions {
  root: string;
  argv: readonly string[];
  fetch: RegistryFetch;
  now: Date;
  wait: (ms: number) => Promise<void>;
  log: (line: string) => void;
}

interface Finding {
  entry: LockfileEntry;
  verdict: Verdict | { status: 'excluded' };
}

function baseResolutions(root: string, requested: string | undefined): Map<string, string> {
  const ref = requested ?? gitText(['merge-base', 'HEAD', DEFAULT_UPSTREAM], { cwd: root });
  const text = showAtRef(ref, LOCKFILE, { cwd: root });
  if (text === null) throw new Error(`${LOCKFILE} cannot be read at the base ${ref}`);
  return new Map(lockfileEntries(text).map((entry) => [entry.key, entry.resolution]));
}

function selectEntries({ root, argv, log }: CheckOptions): LockfileEntry[] {
  const { values } = parseArgs({
    args: [...argv],
    options: { all: { type: 'boolean' }, base: { type: 'string' } },
  });
  const entries = lockfileEntries(readFileSync(join(root, LOCKFILE), 'utf8'));
  if (values.all) return entries;
  if (values.base !== undefined && isAbsentCommit(values.base, { cwd: root })) {
    log(`${LABEL} ${values.base} is not a commit of this clone, so every entry is read`);
    return entries;
  }
  const known = baseResolutions(root, values.base);
  return entries.filter((entry) => known.get(entry.key) !== entry.resolution);
}

async function judgePackage(
  entries: readonly LockfileEntry[],
  policy: TrustPolicy,
  options: CheckOptions,
): Promise<Finding[]> {
  const [first] = entries;
  if (first === undefined) return [];
  try {
    const document = await fetchPackument(first.name, options);
    const context = { policy, now: options.now };
    return entries.map((entry) => ({ entry, verdict: judge(document, entry.version, context) }));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return entries.map((entry) => ({ entry, verdict: { status: 'unchecked', reason } }));
  }
}

async function judgeEntries(
  entries: readonly LockfileEntry[],
  options: CheckOptions,
): Promise<Finding[]> {
  const policy = trustPolicy(readFileSync(join(options.root, WORKSPACE), 'utf8'));
  const included = entries.filter((entry) => !isExcluded(policy, entry));
  const settled: Finding[] = entries
    .filter((entry) => isExcluded(policy, entry))
    .map((entry) => ({ entry, verdict: { status: 'excluded' } }));
  const foreign: Finding[] = included
    .filter((entry) => !entry.fromRegistry)
    .map((entry) => ({
      entry,
      verdict: { status: 'unchecked', reason: 'it does not resolve from the npm registry' },
    }));
  const names = Map.groupBy(
    included.filter((entry) => entry.fromRegistry),
    (entry) => entry.name,
  );
  const judged = await mapBounded([...names.values()], CONCURRENT_REQUESTS, (group) =>
    judgePackage(group, policy, options),
  );
  return [...settled, ...foreign, ...judged.flat()];
}

function report(findings: readonly Finding[], log: (line: string) => void): number {
  const count = { trusted: 0, excluded: 0, ignored: 0, downgrade: 0, unchecked: 0 };
  for (const { entry, verdict } of findings) {
    count[verdict.status] += 1;
    if (verdict.status === 'downgrade') log(`${LABEL} DOWNGRADE ${entry.key}: ${verdict.reason}`);
    if (verdict.status === 'unchecked') log(`${LABEL} NOT CHECKED ${entry.key}: ${verdict.reason}`);
  }
  log(
    `${LABEL} ${findings.length} entries: ${count.trusted} trusted, ${count.excluded} excluded, ${count.ignored} past trustPolicyIgnoreAfter, ${count.downgrade} downgraded, ${count.unchecked} not checked`,
  );
  if (count.downgrade > 0) return EXIT.downgrade;
  return count.unchecked > 0 ? EXIT.unchecked : EXIT.trusted;
}

export async function checkLockfileTrust(options: CheckOptions): Promise<number> {
  try {
    return report(await judgeEntries(selectEntries(options), options), options.log);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    options.log(`${LABEL} NOT CHECKED: ${reason}`);
    return EXIT.unchecked;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await checkLockfileTrust({
    root: process.cwd(),
    argv: process.argv.slice(2),
    fetch,
    now: new Date(),
    wait: (ms) => sleep(ms),
    log: (line) => console.log(line),
  });
}
