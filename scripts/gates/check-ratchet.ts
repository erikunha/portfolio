import { boundaryCounts, boundaryEdges } from '../boundaries/report.ts';
import { isMain } from '../lib/is-main.ts';
import { biomeCounts } from './biome-counts.ts';
import { countTestComments } from './check-comments.ts';
import { fixtureGaps } from './manifest.ts';
import { countProblems, readRatchet } from './ratchet.ts';
import { unitSuiteCounts } from './unit-suite-counts.ts';

export const EXIT = { OK: 0, FAILED: 1 } as const;

function inProcessCounts(root: string) {
  return {
    'gate-fixture-gaps': fixtureGaps(),
    ...boundaryCounts(boundaryEdges(root)),
    'comments/tests': countTestComments(root),
    suite: unitSuiteCounts(root),
  };
}

export async function measureCounts(root: string): Promise<Record<string, number>> {
  const biome = biomeCounts(root);
  try {
    const { suite, ...sources } = inProcessCounts(root);
    return { ...sources, ...(await biome), ...suite };
  } finally {
    await Promise.allSettled([biome]);
  }
}

export async function checkRatchet(root: string, write: (line: string) => void): Promise<number> {
  const measured = await measureCounts(root);
  const problems = countProblems(readRatchet(root).counts, measured);
  for (const [id, count] of Object.entries(measured)) write(`${id}: ${count}`);
  for (const problem of problems) write(`ratchet: ${problem}`);
  return problems.length === 0 ? EXIT.OK : EXIT.FAILED;
}

if (isMain(import.meta.url)) {
  process.exit(await checkRatchet(process.cwd(), (line) => process.stdout.write(`${line}\n`)));
}
