import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';

const KILL_ROUNDS = 5;

const leaders = new Set<number>();

function targets(): number[] {
  const listing = spawnSync('ps', ['-ax', '-o', 'pid=,ppid=,pgid=,stat='], { encoding: 'utf8' });
  const rows = (listing.stdout ?? '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((row) => row.length > 1 && !row[3]?.startsWith('Z'))
    .map(([pid, ppid, pgid]) => ({ pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid) }));
  const found = new Set(rows.filter((row) => leaders.has(row.pgid)).map((row) => row.pid));
  let size = -1;
  while (size !== found.size) {
    size = found.size;
    for (const row of rows) if (found.has(row.ppid)) found.add(row.pid);
  }
  return [...found].reverse();
}

function reap(): void {
  for (let round = 0; round < KILL_ROUNDS; round++) {
    const found = targets();
    if (found.length === 0) return;
    for (const pid of found) {
      try {
        process.kill(pid, 'SIGKILL');
        // biome-ignore lint/suspicious/noEmptyBlockStatements: kill throws for a process that already exited, and a gone process needs no signal
      } catch {}
    }
  }
}

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const pid = Number(line.slice(1));
    if (line.startsWith('+')) leaders.add(pid);
    else leaders.delete(pid);
  })
  .on('close', reap);
