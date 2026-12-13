import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, posix, sep } from 'node:path';
import { importClosure } from './import-closure.ts';

export interface LedgerEntry {
  hash: string;
  lastModified: string;
}

export type Ledger = Record<string, LedgerEntry>;

const APP_DIRECTORY = 'app';
const PAGE_FILE = /^page\.(?:tsx|mdx)$/;
const SOURCE_PAGE = /\.tsx$/;
const ROUTE_GROUP = /^\(.+\)$/;
const DYNAMIC_SEGMENT = /^\[.*\]$/;
const NON_PAGE_SEGMENTS: ReadonlySet<string> = new Set(['api']);
const CONTENT_PREFIX = 'content/';
const HASH_LENGTH = 16;
const NUL = '\0';

const toPosix = (path: string): string => path.split(sep).join(posix.sep);

function pageFiles(root: string): string[] {
  return readdirSync(join(root, APP_DIRECTORY), { recursive: true })
    .map(String)
    .filter((file) => PAGE_FILE.test(basename(file)))
    .map((file) => toPosix(join(APP_DIRECTORY, file)))
    .sort();
}

function routeOf(file: string): string | null {
  const segments = file.split(posix.sep).slice(1, -1);
  if (segments.some((segment) => DYNAMIC_SEGMENT.test(segment) || NON_PAGE_SEGMENTS.has(segment))) {
    return null;
  }
  const path = segments.filter((segment) => !ROUTE_GROUP.test(segment)).join(posix.sep);
  return `/${path}`;
}

export function discoverRoutes(root: string): Record<string, string> {
  const routes: Record<string, string> = {};
  for (const file of pageFiles(root)) {
    const route = routeOf(file);
    if (route !== null) routes[route] = file;
  }
  return routes;
}

export function trackedFiles(entry: string, root: string): string[] {
  if (!SOURCE_PAGE.test(entry)) return [entry];
  return importClosure([entry], root).filter(
    (file) => file === entry || file.startsWith(CONTENT_PREFIX),
  );
}

function hashFiles(files: readonly string[], root: string): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file}${NUL}`);
    hash.update(readFileSync(join(root, file)));
    hash.update(NUL);
  }
  return hash.digest('hex').slice(0, HASH_LENGTH);
}

export function routeHashes(root: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(discoverRoutes(root)).map(([route, entry]) => [
      route,
      hashFiles(trackedFiles(entry, root), root),
    ]),
  );
}

export function refreshLedger(
  previous: Ledger,
  hashes: Record<string, string>,
  day: string,
): Ledger {
  return Object.fromEntries(
    Object.entries(hashes).map(([route, hash]) => {
      const known = previous[route];
      return [route, known?.hash === hash ? known : { hash, lastModified: day }];
    }),
  );
}

export function ledgerDrift(ledger: Ledger, hashes: Record<string, string>): string[] {
  const routes = new Set([...Object.keys(ledger), ...Object.keys(hashes)]);
  return [...routes].filter((route) => ledger[route]?.hash !== hashes[route]).sort();
}
