import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const TRACE_SUFFIX = '.nft.json';

export interface ServerTrace {
  route: string;
  files: number;
  bytes: number;
}

function measureTrace(serverDir: string, name: string): ServerTrace {
  const path = join(serverDir, name);
  const { files }: { files: string[] } = JSON.parse(readFileSync(path, 'utf8'));
  const bytes = files.reduce((sum, file) => sum + statSync(resolve(dirname(path), file)).size, 0);
  return { route: name.slice(0, -TRACE_SUFFIX.length), files: files.length, bytes };
}

export function measureServerTraces(serverDir: string): ServerTrace[] {
  return readdirSync(serverDir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(TRACE_SUFFIX))
    .map((name) => measureTrace(serverDir, name))
    .sort((a, b) => b.bytes - a.bytes);
}
