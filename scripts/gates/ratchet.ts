import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const RATCHET_FILE = 'scripts/gates/ratchet.json';

export interface RetiredGate {
  readonly id: string;
  readonly adr: string;
}

export interface RatchetFile {
  readonly counts: Readonly<Record<string, number>>;
  readonly gates: readonly string[];
  readonly retired: readonly RetiredGate[];
}

export function readRatchet(root: string): RatchetFile {
  return JSON.parse(readFileSync(join(root, RATCHET_FILE), 'utf8')) as RatchetFile;
}

export function countProblems(
  committed: Readonly<Record<string, number>>,
  measured: Readonly<Record<string, number>>,
): string[] {
  const ids = new Set([...Object.keys(committed), ...Object.keys(measured)]);
  return [...ids].sort().flatMap((id) => {
    const before = committed[id];
    const now = measured[id];
    if (before === undefined) return [`${id}: commit its starting count ${now} in ${RATCHET_FILE}`];
    if (now === undefined) return [`${id}: the committed count has no measurement`];
    if (now > before)
      return [`${id}: ${now} is above the committed ${before}; a count may only fall`];
    if (now < before) return [`${id}: ${now} is below the committed ${before}; lower it to ${now}`];
    return [];
  });
}

export function lockProblems(
  manifestIds: readonly string[],
  ratchet: RatchetFile,
  root: string,
): string[] {
  const listed = new Set(manifestIds);
  const locked = new Set(ratchet.gates);
  const retiredIds = new Set(ratchet.retired.map((entry) => entry.id));
  const removed = ratchet.gates
    .filter((id) => !listed.has(id) && !retiredIds.has(id))
    .map((id) => `${id} left the manifest without a retired entry and a decision record`);
  const unlocked = manifestIds
    .filter((id) => !locked.has(id))
    .map((id) => `${id} is in the manifest but not in the lock list of ${RATCHET_FILE}`);
  const unrecorded = ratchet.retired
    .filter((entry) => !existsSync(join(root, entry.adr)))
    .map((entry) => `${entry.id} is retired by ${entry.adr}, which does not exist`);
  const revived = ratchet.retired
    .filter((entry) => listed.has(entry.id))
    .map((entry) => `${entry.id} is both retired and in the manifest`);
  return [...removed, ...unlocked, ...unrecorded, ...revived];
}
