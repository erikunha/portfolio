import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RATCHET_FILE, type RatchetFile } from '@/scripts/gates/ratchet';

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
