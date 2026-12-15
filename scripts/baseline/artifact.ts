import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Snapshot } from './diff';

export const CAPTURE_MARKER = '.baseline-capture';

const PARENT_SEGMENT = '..';
const PATH_SEPARATOR = '/';
const TEXT_ENCODING = 'utf8';

function isInside(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path !== '' && !path.startsWith(PARENT_SEGMENT) && !isAbsolute(path);
}

function clearPreviousCapture(dir: string): void {
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir);
  if (entries.length === 0) return;
  if (!entries.includes(CAPTURE_MARKER)) {
    throw new Error(`${dir} exists and is not a baseline capture, refusing to overwrite it`);
  }
  for (const entry of entries) rmSync(join(dir, entry), { recursive: true, force: true });
}

export function writeSnapshot(dir: string, snapshot: Snapshot): void {
  const root = resolve(dir);
  for (const path of Object.keys(snapshot)) {
    if (isAbsolute(path) || !isInside(root, resolve(root, path))) {
      throw new Error(`${path} points outside the capture directory`);
    }
  }
  clearPreviousCapture(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, CAPTURE_MARKER), '');
  for (const [path, content] of Object.entries(snapshot)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, TEXT_ENCODING);
  }
}

function collect(root: string, relDir: string, into: Record<string, string>): void {
  for (const entry of readdirSync(join(root, relDir), { withFileTypes: true })) {
    const rel = relDir === '' ? entry.name : `${relDir}${PATH_SEPARATOR}${entry.name}`;
    if (entry.isDirectory()) collect(root, rel, into);
    else if (entry.name !== CAPTURE_MARKER) {
      into[rel.split(sep).join(PATH_SEPARATOR)] = readFileSync(join(root, rel), TEXT_ENCODING);
    }
  }
}

export function readSnapshot(dir: string): Record<string, string> {
  if (!existsSync(dir)) throw new Error(`${dir} does not exist`);
  const snapshot: Record<string, string> = {};
  collect(resolve(dir), '', snapshot);
  return snapshot;
}
