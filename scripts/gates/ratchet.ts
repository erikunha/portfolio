import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const RATCHET_FILE = 'scripts/gates/ratchet.json';

interface RetiredGate {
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
